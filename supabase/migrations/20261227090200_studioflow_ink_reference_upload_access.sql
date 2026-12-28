-- Guests now upload with signed tokens from /api/ink-reference-upload.
-- Apply only after the website that uses that endpoint is deployed.
alter policy ink_references_anon_upload on storage.objects to authenticated;
