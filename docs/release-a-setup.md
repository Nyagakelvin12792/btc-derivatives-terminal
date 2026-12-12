# Release A staging checklist

Apply supabase/migrations/20261210_workspace_capture.sql in staging. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY for the same project. Configure the Supabase email sign-in template to include {{ .Token }}. Never expose service credentials in browser settings.

Test two accounts and two browsers. Save on A, sign in on B and restore. Verify the same drawings, profile and VWAP settings. Try conflicting writes and verify access denial for a different user. Local backups use workspace.backup.<timestamp>. Shared devices retain browser data. This version uses manual transfer and memory-only login. Simulator balances and risk preferences remain local.

For archive testing set server-only SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET and BTC_CHAIN_CAPTURE=1. Redeploy. Call the existing authenticated snapshot endpoint twice within one UTC minute. Verify one row, inspect contract fields and monitor missed slots. The repository schedules daily snapshots only. No continuous trade or depth history. Measure database growth before increasing frequency. Disable the flag to stop new archive writes. Keep historical rows.

Review and placement are separate clicks. Renew review after changed draft terms, increased planned loss, fill movement above one basis point or quantity movement above one percent. Test moving quotes before release. Replay sampling excludes future observation timestamps but still requires causal source bars. Partial entry fills, full chart synchronization and automatic account sync remain open.
