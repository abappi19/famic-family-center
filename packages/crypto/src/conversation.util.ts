/** The id both phones give a direct chat; the center builds web push links from it. */
export const directConversationId = (a: string, b: string) => `direct:${[a, b].sort().join(':')}`;
