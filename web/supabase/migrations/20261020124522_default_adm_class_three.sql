-- Use ADM class 3 as the default semi-trailer profile for every truck.
UPDATE public.trucks
SET adm_class = 3
WHERE adm_class IS DISTINCT FROM 3;

ALTER TABLE public.trucks
  ALTER COLUMN adm_class SET DEFAULT 3,
  ALTER COLUMN adm_class SET NOT NULL;
