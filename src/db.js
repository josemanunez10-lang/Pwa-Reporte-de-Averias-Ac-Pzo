import Dexie from 'dexie'

export const db = new Dexie('averias-ac-db')

db.version(1).stores({
  reports: 'id, sector, status, estado, created_at_device',
  outbox: 'id, status, client_uuid, created_at',
})
