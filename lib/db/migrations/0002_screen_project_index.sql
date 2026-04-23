CREATE INDEX IF NOT EXISTS "Document_screen_projectId_idx"
  ON "Document" (("metadata"->>'projectId'))
  WHERE "text" = 'screen';
