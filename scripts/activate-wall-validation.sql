-- Run only after verifying the production endpoint and project.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('btc-wall-validation-v1', '* * * * *', 'select wall_private.dispatch()');
-- Pause without deleting any observations:
-- select cron.unschedule('btc-wall-validation-v1');
