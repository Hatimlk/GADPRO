-- Un document de conformité (carte grise, visite technique, tachygraphe...) a une échéance
-- connue bien avant que le fichier scanné ne soit disponible. logistics_documents imposait un
-- fichier pour toute ligne ; on autorise désormais une ligne "échéance seule", complétée plus
-- tard par un vrai fichier si besoin. Les deux cas restent cohérents entre eux (CHECK ci-dessous),
-- et un import historique (sans fichier, juste une date relevée dans un classeur) devient possible.
ALTER TABLE logistics_documents ALTER COLUMN storage_key DROP NOT NULL;
ALTER TABLE logistics_documents ALTER COLUMN mime_type DROP NOT NULL;
ALTER TABLE logistics_documents ALTER COLUMN extension DROP NOT NULL;
ALTER TABLE logistics_documents ALTER COLUMN size_bytes DROP NOT NULL;
ALTER TABLE logistics_documents ALTER COLUMN sha256 DROP NOT NULL;
ALTER TABLE logistics_documents ALTER COLUMN scan_status DROP NOT NULL;
ALTER TABLE logistics_documents ALTER COLUMN scan_engine DROP NOT NULL;
ALTER TABLE logistics_documents ADD CONSTRAINT logistics_documents_file_consistency
  CHECK ((storage_key IS NULL) = (sha256 IS NULL) AND (storage_key IS NULL) = (scan_status IS NULL));
ALTER TABLE logistics_documents ADD COLUMN IF NOT EXISTS historical_key TEXT UNIQUE;
ALTER TABLE logistics_documents ADD COLUMN IF NOT EXISTS historical_data JSONB;
