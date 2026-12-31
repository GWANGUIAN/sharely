import { err, ok, type Result } from "@sharely/core";
import type { StorageError } from "@sharely/platform";

const VERSION = 1;
export const STORES = ["client", "preferences", "secrets", "files", "parts"] as const;
export type StoreName = (typeof STORES)[number];

/** Asks for everything at once, and returns how to read the answers when all of it is done. */
type Work<Value> = (transaction: IDBTransaction) => () => Value;

export interface WebStore {
  read<Value>(
    stores: readonly StoreName[],
    work: Work<Value>,
  ): Promise<Result<Value, StorageError>>;
  /** All of it happens or nothing. Once it returns, it is there after a crash as well. */
  write<Value>(
    stores: readonly StoreName[],
    work: Work<Value>,
  ): Promise<Result<Value, StorageError>>;
}

/**
 * The one database of the web app. Safari can lose the connection to it while the app is in the
 * background, so each request opens it again if needed.
 */
export function openWebStore(name: string): WebStore {
  let opening: Promise<IDBDatabase> | null = null;
  const connect = () => {
    opening ??= openDatabase(name, () => {
      opening = null;
    });
    return opening;
  };
  const run = async <Value>(
    stores: readonly StoreName[],
    mode: IDBTransactionMode,
    work: Work<Value>,
  ): Promise<Result<Value, StorageError>> => {
    for (let isAgain = false; ; isAgain = true) {
      const database = await connect().catch(failureOf);
      if (typeof database === "string") {
        opening = null;
        return err(database);
      }
      try {
        const transaction = database.transaction(stores, mode, { durability: "strict" });
        return ok(await finish(transaction, work));
      } catch (error) {
        const isLost = error instanceof DOMException && error.name === "InvalidStateError";
        if (!isLost || isAgain) return err(failureOf(error));
        opening = null;
      }
    }
  };
  return {
    read: (stores, work) => run(stores, "readonly", work),
    write: (stores, work) => run(stores, "readwrite", work),
  };
}

function openDatabase(name: string, onLost: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, VERSION);
    request.onupgradeneeded = () => {
      for (const store of STORES) request.result.createObjectStore(store);
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onclose = onLost;
      // A newer version of the app wants to change it.
      database.onversionchange = () => {
        database.close();
        onLost();
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
}

function finish<Value>(transaction: IDBTransaction, work: Work<Value>): Promise<Value> {
  return new Promise((resolve, reject) => {
    transaction.onabort = () => reject(transaction.error);
    const answer = work(transaction);
    transaction.oncomplete = () => resolve(answer());
  });
}

const failureOf = (error: unknown): StorageError =>
  error instanceof DOMException && error.name === "QuotaExceededError" ? "full" : "unavailable";
