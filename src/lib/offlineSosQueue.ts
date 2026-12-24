export interface QueuedSosPayload {
  queueId: string;
  queuedAt: string;
  title: string;
  disaster_type: string;
  severity: 'Critical' | 'High' | 'Moderate' | 'Low';
  status: 'Active';
  state_id: number;
  district: string;
  lat: number;
  lon: number;
  affected_count: number;
  casualties: number;
  summary: string;
}

const STORAGE_KEY = 'bharat_drishti_offline_sos_queue_v1';

export function listQueuedSos(): QueuedSosPayload[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedSosPayload[]) : [];
  } catch {
    return [];
  }
}

export function enqueueSos(payload: Omit<QueuedSosPayload, 'queueId' | 'queuedAt'>): QueuedSosPayload {
  const entry: QueuedSosPayload = {
    ...payload,
    queueId: `SOS-OFF-${Date.now().toString(36).toUpperCase()}`,
    queuedAt: new Date().toISOString(),
  };
  const next = [entry, ...listQueuedSos()];
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return entry;
}

export function removeQueuedSos(queueId: string): void {
  const next = listQueuedSos().filter((item) => item.queueId !== queueId);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export async function flushQueuedSos(): Promise<{ sent: number; remaining: number }> {
  const queue = listQueuedSos();
  if (queue.length === 0) return { sent: 0, remaining: 0 };

  let sent = 0;
  for (const item of queue) {
    try {
      const res = await fetch('/api/disasters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: item.title,
          disaster_type: item.disaster_type,
          severity: item.severity,
          status: item.status,
          state_id: item.state_id,
          district: item.district,
          lat: item.lat,
          lon: item.lon,
          affected_count: item.affected_count,
          casualties: item.casualties,
          summary: `${item.summary} [Auto-synced from offline queue ${item.queueId}]`,
        }),
      });
      if (res.ok) {
        removeQueuedSos(item.queueId);
        sent += 1;
      }
    } catch {
      // Stop attempting if network dropped again
      break;
    }
  }

  return { sent, remaining: listQueuedSos().length };
}
