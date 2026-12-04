/// <reference types="astro/client" />

declare var document: typeof document;

declare module 'turndown-plugin-gfm' {
    export function gfm(service: import('turndown')): void;
}

interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void>;
    readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent;
}

interface Window {
    keyboardNavigation: object;
    showDialog: (message: string | typeof document.body, options?: { title?: string; icon?: string }) => void;
    showToast: (message: string, options?: { title?: string; icon?: string }) => void;
    showConfirm: (message: string, options?: { title?: string; confirmLabel?: string; cancelLabel?: string; icon?: string }) => Promise<boolean>;
    showPrompt: (message: string, options?: { title?: string; confirmLabel?: string; cancelLabel?: string; icon?: string; inputLabel?: string; placeholder?: string; maxLength?: number }) => Promise<string | null>;
    showError: (message: string, title?: string) => void;
    showWarning: (message: string, title?: string) => void;
    showSuccess: (message: string) => void;
    showSuccessAfterNavigation: (message: string) => void;
    showInfo: (message: string, title?: string) => void;
    Tawk_API?: {
        logout?: (callback: (error?: Error | string) => void) => void;
    };
}

declare namespace App {
    interface Locals {
        user: import('./lib/types').User | null;
        session: import('better-auth').Session | null;
    }
}
