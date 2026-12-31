package app.sharely.android.protocol

// The numbers of packages/core/src/limits.ts.
const val INLINE_CIPHERTEXT_BYTES = 64 * 1024
const val CHUNK_BYTES = 8 * 1024 * 1024
const val FILE_BYTES = 500L * 1024 * 1024
const val MAX_DEVICES = 10
const val TEXT_MS = 7L * 24 * 60 * 60 * 1000
const val FILE_MS = 24L * 60 * 60 * 1000

/** An empty file still has one chunk, so that its end can be verified. */
fun chunkCount(size: Long): Int = maxOf(1, ((size + CHUNK_BYTES - 1) / CHUNK_BYTES).toInt())
