import {Pool,type PoolClient,type QueryResultRow} from "pg";
import {databaseSsl} from "@/scripts/db-ssl.mjs";
declare global{var __malayaDbPool:Pool|undefined;}
function createPool(){
  const connectionString=process.env.DATABASE_URL;
  if(!connectionString)throw new Error("DATABASE_URL is not configured");
  return new Pool({connectionString,max:Number(process.env.DB_POOL_MAX??5),idleTimeoutMillis:30000,connectionTimeoutMillis:10000,ssl:databaseSsl(connectionString)});
}
export function getDb(){if(!global.__malayaDbPool)global.__malayaDbPool=createPool();return global.__malayaDbPool;}
export function isDatabaseConfigured(){return Boolean(process.env.DATABASE_URL);}
export function query<T extends QueryResultRow=QueryResultRow>(text:string,values:unknown[]=[]){return getDb().query<T>(text,values);}
export async function withTransaction<T>(fn:(client:PoolClient)=>Promise<T>){const client=await getDb().connect();try{await client.query("BEGIN");const result=await fn(client);await client.query("COMMIT");return result;}catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}}
/** How many times one Telegram update is processed before we give up (Telegram retries non-2xx). */
export const TELEGRAM_UPDATE_MAX_ATTEMPTS = 3;

/**
 * Claims an update for processing. A new update is claimed once; an update whose previous
 * attempt failed (last_error set) or stalled (> 2 min without completion) is re-claimed on
 * Telegram's retry, up to TELEGRAM_UPDATE_MAX_ATTEMPTS. Completed updates are never re-run.
 */
export async function claimTelegramUpdate(updateId: number) {
  if (!isDatabaseConfigured()) return true;
  const result = await query<{ update_id: string }>(
    `INSERT INTO telegram_updates(update_id, processing_at, attempts)
     VALUES($1, now(), 1)
     ON CONFLICT(update_id) DO UPDATE
       SET processing_at = now(), attempts = telegram_updates.attempts + 1, last_error = NULL
       WHERE telegram_updates.processed_at IS NULL
         AND telegram_updates.attempts < $2
         AND (telegram_updates.last_error IS NOT NULL OR telegram_updates.processing_at < now() - interval '2 minutes')
     RETURNING update_id`,
    [updateId, TELEGRAM_UPDATE_MAX_ATTEMPTS],
  );
  return result.rowCount === 1;
}

export async function completeTelegramUpdate(updateId: number) {
  if (!isDatabaseConfigured()) return;
  await query(
    "UPDATE telegram_updates SET processed_at=now(), last_error=NULL WHERE update_id=$1",
    [updateId],
  );
}

export async function failTelegramUpdate(updateId: number, error: unknown) {
  if (!isDatabaseConfigured()) return;
  await query(
    "UPDATE telegram_updates SET last_error=$2 WHERE update_id=$1",
    [updateId, error instanceof Error ? error.message.slice(0, 500) : "Telegram update failed"],
  );
}
