-- Client status "Service completed": the client was served and the work is finished (e.g. a consultation given, an
-- application decided). Different from "Abandoned by client" and "Lost (never became a client)".
alter type public.lead_stage add value if not exists 'completed' before 'abandoned';
