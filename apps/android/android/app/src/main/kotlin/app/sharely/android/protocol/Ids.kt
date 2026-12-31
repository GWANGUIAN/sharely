package app.sharely.android.protocol

import app.sharely.android.crypto.randomBytes
import java.nio.ByteBuffer
import java.util.UUID

/** A UUIDv7: sorts by the time it was made, to the millisecond. */
fun createId(now: Long): String {
    val random = ByteBuffer.wrap(randomBytes(16))
    val high = (now shl 16) or 0x7000 or (random.long and 0x0fff)
    val low = (random.long and 0x3fff_ffff_ffff_ffffL) or Long.MIN_VALUE
    return UUID(high, low).toString()
}
