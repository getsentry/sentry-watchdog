import { PuppeteerLifeCycleEvent, LaunchOptions } from 'puppeteer';
export type CollectorOptions = Partial<typeof DEFAULT_OPTIONS> & {
    location?: string;
};
declare const DEFAULT_OPTIONS: {
    outDir: string;
    reportDir: string;
    title: string;
    emulateDevice: import("puppeteer-core").Device;
    captureHar: boolean;
    captureLinks: boolean;
    enableAdBlock: boolean;
    clearCache: boolean;
    quiet: boolean;
    headless: boolean;
    defaultTimeout: number;
    numPages: number;
    defaultWaitUntil: PuppeteerLifeCycleEvent;
    saveBrowserProfile: boolean;
    saveScreenshots: boolean;
    headers: {};
    blTests: string[];
    puppeteerExecutablePath: string | null;
    extraChromiumArgs: string[];
    extraPuppeteerOptions: Partial<LaunchOptions>;
};
export declare const collect: (inUrl: string, args: CollectorOptions) => Promise<any>;
export {};
