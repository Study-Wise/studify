import config from '@/lib/ai.config';

// OpenAI gpt-image models supported sizes
export type ImageSize = '1024x1024' | '1024x1536' | '1536x1024';

interface GatewayModel {
    id: string;
    type: string;
    released?: number;
}

let latestModels: { fetchedAt: number; ids: Map<string, string> } | undefined;

export async function resolveModel(modelId: string): Promise<string> {
    if (!latestModels || Date.now() - latestModels.fetchedAt > config.modelList.ttl) {
        try {
            const response = await fetch(config.modelList.url, { signal: globalThis.AbortSignal.timeout(3000) });
            if (!response.ok) throw new Error(`Gateway model list returned ${response.status}`);

            const newest = new Map<string, GatewayModel>();
            for (const model of (await response.json()).data) {
                if (model.type !== 'language') continue;

                if (!/-\d+(\.\d+)*(?=-|$)/.test(model.id)) continue;

                const alias = model.id.replace(/-\d+(\.\d+)*(?=-|$)/, '').replace(/-preview/g, '').replace(/(\/[^/-]+)-/, '$1/');

                if ((model.released ?? 0) > (newest.get(alias)?.released ?? 0)) newest.set(alias, model);
            }

            latestModels = { fetchedAt: Date.now(), ids: new Map([...newest].map(([alias, model]) => [alias, model.id])) };
        } catch (error) {
            console.warn('⚠️ Could not load the AI Gateway model list, using the stored model as given:', error);
        }
    }

    return latestModels?.ids.get(modelId) ?? modelId;
}
