package app.sharely.android.page

import app.sharely.android.protocol.InvalidData
import app.sharely.android.protocol.text
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class FrameTest {
    private val frame = Frame(
        buildJsonObject { put("do", JsonPrimitive("쓰기")) },
        listOf(byteArrayOf(0, -1), byteArrayOf()),
    )

    @Test
    fun `a frame comes back as it was`() {
        val read = Frame.decode(frame.encode())
        assertEquals("쓰기", read.body.text("do"))
        assertEquals(2, read.blobs.size)
        assertArrayEquals(byteArrayOf(0, -1), read.blobs[0])
    }

    @Test
    fun `a damaged frame is refused`() {
        val bytes = frame.encode()
        val damaged = listOf(
            byteArrayOf(),
            bytes.copyOf(3),
            bytes.copyOf(bytes.size - 1),
            bytes + 1,
            byteArrayOf(-1, -1, -1, -1, 0),
            byteArrayOf(-1, -1, -1, 127, 0),
        )
        for (each in damaged) assertThrows(InvalidData::class.java) { Frame.decode(each) }
    }

    @Test
    fun `a QR code is found in the picture of the camera`() {
        val link = "https://app.sharely.stream/j#A1b2C3d4"
        val code = QRCodeWriter().encode(link, BarcodeFormat.QR_CODE, 200, 200)
        val (width, height) = 640 to 360
        val picture = ByteArray(width * height) { index ->
            val x = index % width - 250
            val y = index / width - 80
            val isDark = x in 0 until 200 && y in 0 until 200 && code[x, y]
            (if (isDark) 40 else 210).toByte()
        }
        assertEquals(link, readCode(picture, width, height))
        assertNull(readCode(ByteArray(width * height), width, height))
        assertThrows(InvalidData::class.java) { readCode(picture, width, height + 1) }
    }
}
