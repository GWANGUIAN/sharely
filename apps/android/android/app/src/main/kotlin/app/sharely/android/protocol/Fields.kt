package app.sharely.android.protocol

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Data from outside does not have the expected form. Never carries the data itself. */
class InvalidData(what: String) : Exception("invalid $what")

/** Largest whole number that JavaScript keeps exact. */
private const val MAX_COUNT = 9_007_199_254_740_991L

private val ID = Regex("^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$")

fun isId(text: String) = ID.matches(text)

fun parseObject(text: String?): JsonObject {
    if (text == null) throw InvalidData("text")
    val value = try {
        Json.parseToJsonElement(text)
    } catch (_: SerializationException) {
        throw InvalidData("JSON")
    }
    return value as? JsonObject ?: throw InvalidData("object")
}

/** Null for data that does not have the expected form. */
inline fun <Value> validOrNull(read: () -> Value): Value? = try {
    read()
} catch (_: InvalidData) {
    null
}

// Each of these throws `InvalidData` when the field is missing or has another form.

private fun JsonObject.present(name: String): JsonElement? = get(name)?.takeIf { it !is JsonNull }

fun JsonObject.optionalText(name: String): String? {
    val value = get(name) ?: return null
    if (value !is JsonPrimitive || !value.isString) throw InvalidData(name)
    return value.content
}

fun JsonObject.text(name: String): String = optionalText(name) ?: throw InvalidData(name)

fun JsonObject.count(name: String): Long {
    val value = get(name) as? JsonPrimitive
    val number = if (value == null || value.isString) null else value.content.toLongOrNull()
    if (number == null || number !in 0..MAX_COUNT) throw InvalidData(name)
    return number
}

fun JsonObject.positive(name: String): Long =
    count(name).also { if (it == 0L) throw InvalidData(name) }

fun JsonObject.flag(name: String): Boolean {
    val value = get(name) as? JsonPrimitive
    if (value == null || value.isString) throw InvalidData(name)
    return value.content.toBooleanStrictOrNull() ?: throw InvalidData(name)
}

fun JsonObject.id(name: String): String = text(name).also { if (!isId(it)) throw InvalidData(name) }

fun JsonObject.idOrNull(name: String): String? {
    if (!containsKey(name)) throw InvalidData(name)
    return if (present(name) == null) null else id(name)
}

/** Base64url of `sizes` bytes, still as text. */
fun JsonObject.binary(name: String, sizes: IntRange): String {
    val value = text(name)
    val size = value.fromBase64Url()?.size
    if (size == null || size !in sizes) throw InvalidData(name)
    return value
}

fun JsonObject.binary(name: String, size: Int): String = binary(name, size..size)

fun JsonObject.child(name: String): JsonObject =
    get(name) as? JsonObject ?: throw InvalidData(name)

fun JsonObject.childOrNull(name: String): JsonObject? {
    if (!containsKey(name)) throw InvalidData(name)
    return if (present(name) == null) null else child(name)
}

fun JsonObject.list(name: String): JsonArray = get(name) as? JsonArray ?: throw InvalidData(name)

fun JsonObject.objects(name: String): List<JsonObject> =
    list(name).map { it as? JsonObject ?: throw InvalidData(name) }

fun JsonObject.ids(name: String): List<String> = list(name).map {
    val text = (it as? JsonPrimitive)?.takeIf(JsonPrimitive::isString)?.content
    text?.takeIf(::isId) ?: throw InvalidData(name)
}
