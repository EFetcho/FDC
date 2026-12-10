/**
 * Slack member id → dashboard email.
 * Add a line before importing the Inbox list. Anyone missing from this map
 * is imported with no assignee and called out in the dry run.
 * Editing this file does not change the Slack list.
 */
export const SLACK_ASSIGNEE_EMAILS: Readonly<Record<string, string>> = {
  // Eric Fetcho. This is the Inbox assignee id the dashboard already uses.
  U08L8K30V1A: "fetcho@fdcav.com",
};
