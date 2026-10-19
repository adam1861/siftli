ALTER TABLE public.shipments
  ADD COLUMN frequency text NOT NULL DEFAULT 'once',
  ADD COLUMN frequency_days smallint[] NOT NULL DEFAULT '{}'::smallint[];

ALTER TABLE public.shipments
  ADD CONSTRAINT shipments_frequency_check
    CHECK (frequency IN ('once', 'daily', 'weekly', 'custom')),
  ADD CONSTRAINT shipments_frequency_days_check
    CHECK (
      frequency_days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]
      AND (
        (frequency IN ('once', 'daily') AND cardinality(frequency_days) = 0)
        OR (frequency = 'weekly' AND cardinality(frequency_days) = 1)
        OR (frequency = 'custom' AND cardinality(frequency_days) BETWEEN 2 AND 7)
      )
    );
