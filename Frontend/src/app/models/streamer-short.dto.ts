export interface StreamerShortDTO {
    twitchId: number;
    login?: string | null;
    displayName: string;
    avatar: string;
    isLive?: boolean;
    /** Latest recorded stream; absent for channels without one and in older API responses. */
    lastStreamAt?: string;
    lastGame?: string;
    /** ISO 639-1 code from Twitch, or "other". */
    lastStreamLanguage?: string;
    /** First sign-in of the channel: nothing earlier is recorded. Only in the single profile response. */
    statisticsSince?: string;
}
