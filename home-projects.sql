-- One read snapshot of saved T3 conversations. Dates use the environment's local calendar.
WITH live AS (
  SELECT thread_id, COALESCE(project_id, '') AS project, created_at
  FROM orchestration_v2_projection_threads WHERE deleted_at IS NULL
), turns AS (
  SELECT t.project, v.thread_id, date(COALESCE(v.completed_at, v.started_at), 'localtime') AS day,
         COALESCE(a.provider, r.provider, 'unknown') AS provider,
         COALESCE(NULLIF(v.payload_json ->> '$.model', ''),
                  NULLIF(v.payload_json ->> '$.turnTokenUsage.models[0]', ''),
                  NULLIF(r.payload_json ->> '$.modelSelection.model', ''), '未报告模型') AS model,
         v.payload_json ->> '$.turnTokenUsage.usageStatus' AS status,
         v.payload_json ->> '$.turnTokenUsage.inputTokens' AS input,
         v.payload_json ->> '$.turnTokenUsage.outputTokens' AS output,
         v.payload_json ->> '$.turnTokenUsage.cachedInputTokens' AS cached
  FROM orchestration_v2_projection_provider_turns v JOIN live t USING(thread_id)
  LEFT JOIN orchestration_v2_projection_run_attempts a ON a.attempt_id=v.run_attempt_id AND a.thread_id=v.thread_id
  LEFT JOIN orchestration_v2_projection_runs r ON r.run_id=a.run_id AND r.thread_id=v.thread_id
), events AS (
  SELECT project, thread_id, date(created_at,'localtime') AS day, 0 AS messages FROM live
  UNION ALL
  SELECT t.project, m.thread_id, date(m.created_at,'localtime') AS day, count(*) AS messages
  FROM orchestration_v2_projection_messages m JOIN live t USING(thread_id)
  WHERE m.role IN ('user','assistant') GROUP BY t.project, m.thread_id, day
  UNION ALL
  SELECT project, thread_id, day, 0 FROM turns GROUP BY project, thread_id, day
), by_thread AS (
  SELECT project, thread_id, day, sum(messages) AS messages,
         max(day) OVER (PARTITION BY thread_id) AS last_day
  FROM events WHERE day <= date('now','localtime') GROUP BY project,thread_id,day
), activity AS (
  SELECT project, day, sum(messages) AS messages, sum(day=last_day) AS sessions
  FROM by_thread GROUP BY project, day
), amounts AS (
  SELECT project, day, provider, model, count(*) AS turns,
         sum(CASE WHEN input IS NOT NULL OR output IS NOT NULL THEN 1 ELSE 0 END) AS reported,
         sum(CASE WHEN status='complete' AND input IS NOT NULL AND output IS NOT NULL THEN 1 ELSE 0 END) AS complete,
         sum(max(0,coalesce(input,0))) AS input, sum(max(0,coalesce(output,0))) AS output,
         sum(CASE WHEN cached IS NOT NULL AND input IS NOT NULL THEN max(0,min(cached,input)) ELSE 0 END) AS cached,
         sum(CASE WHEN cached IS NOT NULL THEN max(0,coalesce(input,0)) ELSE 0 END) AS cacheInput
  FROM turns WHERE day <= date('now','localtime') GROUP BY project,day,provider,model
), projects AS (
  SELECT project_id AS id, title FROM projection_projects WHERE deleted_at IS NULL
  UNION ALL
  SELECT DISTINCT l.project, '未归档到项目' FROM live l WHERE NOT EXISTS
    (SELECT 1 FROM projection_projects p WHERE p.project_id=l.project AND p.deleted_at IS NULL)
)
SELECT json_object(
  'day',date('now','localtime'),
  'projects',(SELECT json_group_array(json_object('id',id,'title',title)) FROM (SELECT * FROM projects ORDER BY title,id)),
  'activity',(SELECT json_group_array(json_object('project',project,'day',day,'sessions',sessions,'messages',messages)) FROM activity),
  'usage',(SELECT json_group_array(json_object('project',project,'day',day,'provider',provider,'model',model,
    'turns',turns,'reported',reported,'complete',complete,'input',input,'output',output,'cached',cached,'cacheInput',cacheInput)) FROM amounts)
) AS studio
