-- V21 (Sprint 7; BE-7.04): the API records how a discrepancy was resolved, not just a note.
ALTER TABLE core.discrepancies
  ADD COLUMN resolution text CONSTRAINT ck_discrepancies_resolution CHECK (resolution IN
    ('WRITTEN_OFF','FOUND','CHARGED_TO_STAFF','SUPPLIER_CLAIM','NO_ACTION'));
ALTER TABLE core.discrepancies
  ADD CONSTRAINT ck_discrepancies_resolution_set CHECK (status <> 'RESOLVED' OR resolution IS NOT NULL) NOT VALID;
