-- What the scan made of each inbound message, so triage can be sorted.
--
-- The verdict and a short reason only. The body is read in memory to reach the
-- verdict and is not kept: Gmail holds the mail, HQ holds the id.
ALTER TABLE messages ADD COLUMN scan_code TEXT;
ALTER TABLE messages ADD COLUMN scan_reason TEXT;
