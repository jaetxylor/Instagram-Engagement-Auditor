function auditExportEnvelope(run, {
  exportedAt = new Date().toISOString(),
  tool = "Instagram Engagement Auditor",
  version = "4.0.0",
  creator = "@jaetxylor"
} = {}) {
  if (!run || typeof run !== "object") throw new TypeError("An audit run is required for export.");

  return {
    exportSchemaVersion: 1,
    meta: {
      tool,
      version,
      creator,
      exportedAt
    },
    audit: run
  };
}

export function buildAuditExport(run, options = {}) {
  const envelope = auditExportEnvelope(run, options);
  envelope.audit = JSON.parse(JSON.stringify(run));
  return envelope;
}

export function serializeAuditJson(run, options = {}) {
  // Avoid a second full copy of the audit and whitespace overhead on mobile.
  return JSON.stringify(auditExportEnvelope(run, options));
}
