import { FieldValue, type Firestore } from 'firebase-admin/firestore';

export interface WriteAuditInput {
  db: Firestore;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export async function writeAuditLog(input: WriteAuditInput): Promise<void> {
  await input.db.collection('auditLogs').add({
    actorUid: input.actorUid,
    actorEmail: input.actorEmail,
    actorRole: input.actorRole,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    summary: input.summary.slice(0, 300),
    metadata: input.metadata ?? {},
    createdAt: FieldValue.serverTimestamp(),
  });
}
