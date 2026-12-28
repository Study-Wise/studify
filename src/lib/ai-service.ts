import * as Sentry from '@sentry/astro';
import * as ai from 'ai';
import { stepCountIs, type GenerateTextResult, type FilePart, type ImagePart, type ModelMessage, type StepResult, type ToolCallPart, type ToolSet } from 'ai';
import 'dotenv/config';
import { nanoid } from 'nanoid';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { ZodSchema } from 'zod';

import { eq } from 'drizzle-orm';
import db from '@/db';
import { threadsTable } from '@/db/schema';

import config from '@/lib/ai.config';
import { resolveModel } from '@/lib/models';
import type { ToolCallLogEntry, UploadedFile } from '@/lib/threads';
import { defaultTools, tools, type ToolSelection } from '@/lib/tools';
import { uploadFile } from '@/lib/uploadthing';
import { PROVIDER_CREDIT_CODES, PROVIDER_CREDIT_MESSAGE, VendorError } from '@/lib/user-errors';

export interface ClientToolCall extends Pick<ToolCallPart, 'toolName' | 'toolCallId'> {
    args: Record<string, string | number | boolean | undefined>;
}

export interface AIGenerationResult extends Pick<GenerateTextResult<ToolSet, never>, 'text'> {
    clientToolCalls: ClientToolCall[];
    toolCallLog: ToolCallLogEntry[];
}

const imageTypesToConvert = ['image/svg+xml', 'image/bmp', 'image/x-windows-bmp', 'image/tiff', 'image/x-tiff'];
const CREDIT_ALERT_TAG = 'ai_provider_credits';
const CREDIT_ALERT_VALUE = 'exhausted';
const CREDIT_ALERT_MESSAGE = 'AI provider credits exhausted';

export function isProviderCreditError<T>(error: T): boolean {
    if (!error || typeof error !== 'object') return false;

    const pending: object[] = [error];
    const seen = new Set<object>();
    while (pending.length > 0 && seen.size < 20) {
        const details = pending.pop();
        if (!details || seen.has(details)) continue;
        seen.add(details);

        const statusCodes = ['statusCode' in details && details.statusCode, 'status' in details && details.status];
        const errorCodes = ['code' in details && details.code, 'type' in details && details.type];
        if (statusCodes.includes(402)) return true;
        if (errorCodes.some(value => typeof value === 'string' && PROVIDER_CREDIT_CODES.has(value.toLowerCase()))) return true;
        if ('message' in details && typeof details.message === 'string' && PROVIDER_CREDIT_MESSAGE.test(details.message)) return true;

        const nested = [
            'cause' in details && details.cause,
            'lastError' in details && details.lastError,
            'data' in details && details.data,
            'error' in details && details.error,
            'response' in details && details.response,
        ];
        pending.push(...nested.filter(value => value !== null && typeof value === 'object'));
        const responseBody = 'responseBody' in details && details.responseBody;
        if (typeof responseBody === 'string' && responseBody.length <= 65536) {
            try {
                const response = JSON.parse(responseBody);
                if (response && typeof response === 'object') pending.push(response);
            } catch {
                // A non-JSON upstream response has no structured quota codes.
            }
        }
    }
    return false;
}

function reportProviderCreditError<T>(error: T): boolean {
    const client = Sentry.getClient();
    if (!client || !isProviderCreditError(error)) return false;

    // Send only the billing signal; do not copy request or provider context.
    const { environment, release } = client.getOptions();
    client.sendEvent({
        type: undefined,
        event_id: randomUUID().replaceAll('-', ''),
        timestamp: Date.now() / 1000,
        platform: 'node',
        environment: environment ?? 'production',
        release,
        message: CREDIT_ALERT_MESSAGE,
        level: 'error',
        tags: { [CREDIT_ALERT_TAG]: CREDIT_ALERT_VALUE },
        fingerprint: [CREDIT_ALERT_TAG, CREDIT_ALERT_VALUE],
    });
    return true;
}

async function withFiles(convoHistory: ModelMessage[], files: UploadedFile[]): Promise<ModelMessage[]> {
    convoHistory.splice(convoHistory.length - 1, 0, ...await Promise.all(files.map(async (file): Promise<ModelMessage> => ({
        role: 'user',
        content: [
            { type: 'text', text: `Uploaded file: ${file.name} (uploaded ${file.uploadedAt ?? 'at an unknown time'})` },
            ...(file.type.startsWith('image/')
                ? Array.of<ImagePart>({
                    type: 'image',
                    image: imageTypesToConvert.includes(file.type) ? await sharp(await (await fetch(file.url)).arrayBuffer()).png().toBuffer() : new URL(file.url),
                    mediaType: imageTypesToConvert.includes(file.type) ? 'image/png' : file.type,
                })
                : []),
            ...(!file.type.startsWith('image/') ? Array.of<FilePart>({ type: 'file', data: new URL(file.url), mediaType: file.type }) : []),
        ],
    }))));

    return convoHistory;
}

export async function generateText(
    systemPrompt: string,
    userPrompt: string,
    history: readonly ModelMessage[],
    model: string,
    toolSelection: ToolSelection | 'none' = {},
    maxSteps: number = 25,
    requestId: string = nanoid(),
    files: UploadedFile[] = [],
    remainingAttempts: number = 1,
    validate?: (text: string) => string | undefined,
): Promise<AIGenerationResult> {
    if (toolSelection === 'none') toolSelection = { type: 'include', tools: [] };
    if (!toolSelection.type) {
        toolSelection = { ...toolSelection };
        toolSelection.type = 'include';
        const selectedTools = [...defaultTools];
        selectedTools.push(...(toolSelection.tools ?? []));
        toolSelection.tools = selectedTools;
    }
    if (toolSelection.type === 'exclude') {
        const excludedTools = toolSelection.tools;
        toolSelection = {
            type: 'include',
            tools: defaultTools.filter(name => !excludedTools?.includes(name)),
            context: toolSelection.context,
        };
    }

    const convoHistory = await withFiles(history.filter(msg => msg.role !== 'system' && msg.content !== ''), files);

    if (convoHistory[convoHistory.length - 1]?.role !== 'user' || convoHistory[convoHistory.length - 1]?.content !== userPrompt) convoHistory.push({
        role: 'user',
        content: userPrompt
    });

    const aiModel = await resolveModel(model);
    const aiStartTime = Date.now();
    console.log(`[${requestId}] AI request: model=${aiModel}, messages=${convoHistory.length}`);

    try {
        const result = await ai.generateText({
            model: aiModel,
            system: systemPrompt,
            messages: convoHistory,
            tools: toolSelection.tools?.reduce<ToolSet>((selected, name) => ({ ...selected, [name]: tools[name] }), {}),
            stopWhen: stepCountIs(maxSteps),
            experimental_context: toolSelection.context,
            temperature: 0.7,
        });
        remainingAttempts--;

        console.log(`[${requestId}] AI response received in ${Date.now() - aiStartTime}ms`);

        const validationError = validate?.(result.text);
        if (validationError) {
            if (remainingAttempts > 0 && Number.isSafeInteger(remainingAttempts + 1))
                return generateText(`${systemPrompt}\n\n${validationError}`, userPrompt, history, model, toolSelection, maxSteps, requestId, files, remainingAttempts, validate);
            return Promise.reject(new Error(validationError));
        }

        const clientToolCalls: ClientToolCall[] = [];
        const toolCallLog: ToolCallLogEntry[] = [];

        if (result.steps && result.steps.length > 0) {
            for (const step of result.steps) {
                const stepToolCalls = step.toolCalls ?? [];
                const stepToolResults = step.toolResults ?? [];

                for (const tc of stepToolCalls) {
                    const matchingResult = stepToolResults.find(tr => tr.toolCallId === tc.toolCallId);

                    let result = '';
                    let parsed = null;
                    let status: 'success' | 'error' = 'success';

                    if (matchingResult?.output) {
                        result = typeof matchingResult.output === 'string' ? matchingResult.output : JSON.stringify(matchingResult.output);
                        try {
                            parsed = JSON.parse(result);
                            if (parsed?.status === 'error') status = 'error';
                        } catch {
                            // JSON parse error ignored, status remains as initial value
                        }
                    }

                    toolCallLog.push({
                        toolName: tc.toolName,
                        args: tc.input ?? {},
                        status,
                        result,
                    });
                }
            }
        }

        if (result.toolResults && result.toolResults.length > 0) {
            for (const toolResult of result.toolResults) {
                try {
                    let parsed = null;
                    try {
                        parsed = typeof toolResult.output === 'string' ? JSON.parse(toolResult.output) : toolResult.output;
                    } catch {
                        // JSON parse error ignored, client tool call skipped
                    }

                    if (
                        parsed && typeof parsed === 'object' &&
                        parsed.action === 'open-content' &&
                        typeof parsed.type === 'string' &&
                        typeof parsed.threadId === 'string' &&
                        typeof parsed.category === 'string' &&
                        typeof parsed.mode === 'string'
                    ) clientToolCalls.push({
                        toolName: 'open-content',
                        toolCallId: toolResult.toolCallId,
                        args: {
                            type: parsed.type,
                            threadId: parsed.threadId,
                            category: parsed.category,
                            mode: parsed.mode,
                            url: typeof parsed.url === 'string' ? parsed.url : undefined,
                        },
                    });
                } catch {
                    // JSON parse error ignored, client tool call skipped
                }
            }
        }

        if (result.steps && result.steps.length > 0) {
            for (const step of result.steps) {
                if (step.toolResults && step.toolResults.length > 0) {
                    for (const toolResult of step.toolResults) {
                        try {
                            let parsed = null;

                            try {
                                parsed = typeof toolResult.output === 'string' ? JSON.parse(toolResult.output) : toolResult.output;
                            } catch {
                                // JSON parse error ignored, client tool call skipped
                            }

                            if (
                                parsed && typeof parsed === 'object' &&
                                parsed.action === 'open-content' &&
                                typeof parsed.type === 'string' &&
                                typeof parsed.threadId === 'string' &&
                                typeof parsed.category === 'string' &&
                                typeof parsed.mode === 'string'
                            ) clientToolCalls.push({
                                toolName: 'open-content',
                                toolCallId: toolResult.toolCallId,
                                args: {
                                    type: parsed.type,
                                    threadId: parsed.threadId,
                                    category: parsed.category,
                                    mode: parsed.mode,
                                    url: typeof parsed.url === 'string' ? parsed.url : undefined,
                                },
                            });
                        } catch {
                            // JSON parse error ignored, client tool call skipped
                        }
                    }
                }
            }
        }

        return {
            text: result.text,
            clientToolCalls,
            toolCallLog,
        };
    } catch (error) {
        reportProviderCreditError(error);
        console.error(`❌ [${requestId}] AI generation failed after ${Date.now() - aiStartTime}ms:`, error);
        console.error(`❌ [${requestId}] AI error details:`, {
            errorName: error instanceof Error ? error.name : 'Unknown',
            errorMessage: error instanceof Error ? error.message : error,
            errorStack: error instanceof Error ? error.stack : 'No stack trace'
        });
        throw new VendorError(model.split('/')[0], 'AI generation failed', { cause: error });
    }
}

export async function streamText(
    systemPrompt: string,
    userPrompt: string,
    convoHistory: ModelMessage[],
    model: string,
    toolSelection: ToolSelection | 'none' = {},
    maxSteps: number = 25,
    requestId: string = nanoid(),
    files: UploadedFile[] = []
): Promise<ReturnType<typeof ai.streamText>> {
    if (toolSelection === 'none') toolSelection = { type: 'include', tools: [] };
    if (!toolSelection.type) {
        toolSelection = { ...toolSelection };
        toolSelection.type = 'include';
        const selectedTools = [...defaultTools];
        selectedTools.push(...(toolSelection.tools ?? []));
        toolSelection.tools = selectedTools;
    }
    if (toolSelection.type === 'exclude') {
        const excludedTools = toolSelection.tools;
        toolSelection = {
            type: 'include',
            tools: defaultTools.filter(name => !excludedTools?.includes(name)),
            context: toolSelection.context,
        };
    }

    convoHistory = await withFiles(convoHistory.filter(msg => msg.role !== 'system' && msg.content !== ''), files);

    if (convoHistory[convoHistory.length - 1]?.role !== 'user' || convoHistory[convoHistory.length - 1]?.content !== userPrompt) convoHistory.push({ role: 'user', content: userPrompt });

    const aiModel = await resolveModel(model);
    console.log(`[${requestId}] AI stream request: model=${aiModel}, messages=${convoHistory.length}`);

    return ai.streamText({
        model: aiModel,
        system: systemPrompt,
        messages: convoHistory,
        tools: toolSelection.tools?.reduce<ToolSet>((selected, name) => ({ ...selected, [name]: tools[name] }), {}),
        stopWhen: stepCountIs(maxSteps),
        experimental_context: toolSelection.context,
        onError: ({ error }) => {
            if (!reportProviderCreditError(error)) console.error(error);
        },
    });
}

export function extractToolData(steps: StepResult<ToolSet>[]): {
    clientToolCalls: ClientToolCall[];
    toolCallLog: ToolCallLogEntry[];
} {
    const clientToolCalls: ClientToolCall[] = [];
    const toolCallLog: ToolCallLogEntry[] = [];

    if (!steps || !Array.isArray(steps)) return { clientToolCalls, toolCallLog };

    for (const step of steps) {
        const stepToolCalls = step.toolCalls ?? [];
        const stepToolResults = step.toolResults ?? [];

        for (const tc of stepToolCalls) {
            const matchingResult = stepToolResults.find(tr => tr.toolCallId === tc.toolCallId);

            let result = '';
            let parsed = null;
            let status: 'success' | 'error' = 'success';

            if (matchingResult?.output) {
                const raw = matchingResult.output;
                result = typeof raw === 'string' ? raw : JSON.stringify(raw);
                try {
                    parsed = JSON.parse(result);
                    if (parsed?.status === 'error') status = 'error';
                } catch {
                    // JSON parse error ignored, status remains as initial value
                }
            }

            toolCallLog.push({
                toolName: tc.toolName,
                args: tc.input ?? {},
                status,
                result
            });

            try {
                if (parsed?.action === 'open-content') clientToolCalls.push({
                    toolName: 'open-content',
                    toolCallId: tc.toolCallId,
                    args: {
                        type: parsed.type,
                        threadId: parsed.threadId,
                        category: parsed.category,
                        mode: parsed.mode,
                        url: parsed.url,
                    },
                });
            } catch {
                // JSON parse error ignored, client tool call skipped
            }
        }
    }

    return { clientToolCalls, toolCallLog };
}

export async function generateTitle(convoHistory: ModelMessage[], model: string): Promise<string> {
    const titleRequestId = nanoid();

    try {
        const titleStartTime = Date.now();
        const { text: generatedText } = await ai.generateText({
            model: await resolveModel(model),
            system: 'You are a helpful assistant that generates concise, descriptive titles for conversations.',
            messages: [
                ...convoHistory.filter(msg => msg.role !== 'system'),
                {
                    role: 'user',
                    content: 'Please generate a concise title for this conversation.',
                },
            ],
        });

        console.log(`[${titleRequestId}] Title generated in ${Date.now() - titleStartTime}ms`);
        return generatedText;
    } catch (error) {
        reportProviderCreditError(error);
        console.error(`❌ [${titleRequestId}] Error in generateTitle:`, error);
        console.error(`❌ [${titleRequestId}] Title generation error details:`, {
            errorName: error instanceof Error ? error.name : 'Unknown',
            errorMessage: error instanceof Error ? error.message : error,
            conversationLength: convoHistory.length,
            model
        });
        throw error;
    }
}

export async function paraphraseQuestion(question: string, category: string, mode: string): Promise<string> {
    const requestId = nanoid();

    try {
        const paraphraseStartTime = Date.now();
        const { text } = await ai.generateText({
            model: await resolveModel(config.tiers[config.tier]),
            system:
`You are a helpful assistant that paraphrases student questions to make them clearer and more concise while preserving their original meaning. The question is in the context of ${category} - ${mode}.

IMPORTANT: Only output the paraphrased question, nothing else. Do not add any explanations, quotation marks, or additional text.`,
            messages: [
                {
                    role: 'user',
                    content: question,
                },
            ],
        });

        console.log(`[${requestId}] Question paraphrased in ${Date.now() - paraphraseStartTime}ms`);
        return text;
    } catch (error) {
        reportProviderCreditError(error);
        console.error(`❌ [${requestId}] Error in paraphraseQuestion:`, error);
        console.error(`❌ [${requestId}] Paraphrase error details:`, {
            errorName: error instanceof Error ? error.name : 'Unknown',
            errorMessage: error instanceof Error ? error.message : error,
            originalQuestion: question,
            category,
            mode
        });
        console.warn(`⚠️ [${requestId}] Falling back to original question`);
        return question;
    }
}

export async function generateObject<T>(
    systemPrompt: string,
    userPrompt: string,
    history: readonly ModelMessage[],
    model: string,
    schema: ZodSchema<T>,
    requestId: string = nanoid(),
    remainingAttempts: number = 1,
    validate?: (output: T) => { valid: true } | { valid: false; error: string },
): Promise<T> {
    const convoHistory = history.filter(msg => msg.role !== 'system' && msg.content !== '');

    if (convoHistory.at(-1)?.role !== 'user' || convoHistory.at(-1)?.content !== userPrompt) convoHistory.push({
        role: 'user',
        content: userPrompt
    });

    const aiModel = await resolveModel(model);
    const aiStartTime = Date.now();
    console.log(`[${requestId}] AI generateObject request: model=${aiModel}, messages=${convoHistory.length}`);

    try {
        const result = await ai.generateText({
            model: aiModel,
            system: systemPrompt,
            messages: convoHistory,
            output: ai.Output.object({ schema }),
        });

        if (validate && result.finishReason !== 'stop') throw new Error('AI generation did not finish normally');
        remainingAttempts = Number.isSafeInteger(remainingAttempts) ? remainingAttempts - 1 : 0;
        console.log(`[${requestId}] AI generateObject response received in ${Date.now() - aiStartTime}ms`);

        if (validate) {
            const validation = validate(result.output);
            if (!validation.valid) {
                if (remainingAttempts > 0) return generateObject(systemPrompt, `${userPrompt}\n\nPrevious output failed validation: ${validation.error}`, history, model, schema, requestId, remainingAttempts, validate);
                throw new Error(validation.error);
            }
        }

        return result.output;
    } catch (error) {
        reportProviderCreditError(error);
        console.error(`❌ [${requestId}] AI generateObject failed after ${Date.now() - aiStartTime}ms:`, error);
        throw error;
    }
}

export async function generateImage(prompt: string, threadId: string) {
    const [thread] = await db.select({ category: threadsTable.category, mode: threadsTable.mode }).from(threadsTable).where(eq(threadsTable.id, threadId));

    if (!thread) throw new Error('Thread not found');

    let image;

    try {
        image = (await ai.generateImage({ model: config.image.model, prompt, size: config.image.size })).image;
    } catch (error) {
        reportProviderCreditError(error);
        throw new VendorError('Vercel AI Gateway', `AI Gateway image generation failed: ${error instanceof Error ? error.message : error}`, { cause: error });
    }

    const uploadResult = await uploadFile(new File([new Uint8Array(image.uint8Array)],`generated-image-${thread.category}-${thread.mode}-${Date.now()}.png`, { type: 'image/png' }));

    if (!uploadResult.data) throw new VendorError('UploadThing', 'Failed to upload image - No data in upload result');

    return { url: uploadResult.data.ufsUrl, key: uploadResult.data.key, fileName: uploadResult.data.name };
}
