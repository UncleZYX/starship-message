ALTER TABLE public.score_records
  ADD COLUMN IF NOT EXISTS hits integer NOT NULL DEFAULT 0;

ALTER TABLE public.score_records
  ADD CONSTRAINT score_records_hits_non_negative_check CHECK (hits >= 0);
