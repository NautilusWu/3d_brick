import type { ObjectScript } from '../types/scene';

/** Reconnect copied blocks to copies of the objects they reference. */
export function remapObjectReferences(script: ObjectScript | null | undefined, ids: ReadonlyMap<string, string>) {
  const record = (value: unknown): Record<string, unknown> | undefined =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  const blocks = record(record(script?.workspace)?.blocks)?.blocks;
  if (!Array.isArray(blocks)) return;

  const pending: unknown[] = [...blocks];
  while (pending.length) {
    const block = record(pending.pop());
    if (!block) continue;
    const fields = record(block.fields);
    const key = block.type === 'motion_drive_lap' ? 'ROUTE'
      : block.type === 'sensing_distance' || block.type === 'sensing_touching' ? 'TARGET'
      : undefined;
    if (fields && key && typeof fields[key] === 'string') {
      const id = ids.get(fields[key]);
      if (id) fields[key] = id;
    }
    pending.push(record(block.next)?.block);
    for (const input of Object.values(record(block.inputs) ?? {})) {
      const connection = record(input);
      pending.push(connection?.block, connection?.shadow);
    }
  }
}
