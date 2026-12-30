package app.sharely.android.crypto

import app.sharely.android.protocol.MAX_DEVICES
import app.sharely.android.protocol.RECOVERY_SIGNER
import app.sharely.android.protocol.RecoveryKeys
import app.sharely.android.protocol.Roster
import app.sharely.android.protocol.SignedRoster
import app.sharely.android.protocol.fromBase64Url
import app.sharely.android.protocol.parseObject
import app.sharely.android.protocol.readRoster
import app.sharely.android.protocol.rosterBytes
import app.sharely.android.protocol.toBase64Url
import app.sharely.android.protocol.toText
import app.sharely.android.protocol.validOrNull

/** A roster that this device trusts. */
class VerifiedRoster(val roster: Roster, val signed: SignedRoster)

private class ReadRoster(val roster: Roster, val body: ByteArray)

private fun read(signed: SignedRoster): ReadRoster? {
    val body = signed.body.fromBase64Url() ?: return null
    return validOrNull { ReadRoster(readRoster(parseObject(body.toText())), body) }
}

/** From the storage of this device, so its history was checked before. */
fun trustedRoster(signed: SignedRoster): VerifiedRoster? {
    val (roster, body) = read(signed)?.let { it.roster to it.body } ?: return null
    return VerifiedRoster(roster, signed).takeIf { isSignedBy(roster, signed, body) }
}

/** Null when `signed` may not follow the roster that this device trusts. */
fun verifyRosterChange(current: VerifiedRoster, signed: SignedRoster): VerifiedRoster? {
    val (roster, body) = read(signed)?.let { it.roster to it.body } ?: return null
    if (!mayFollow(current.roster, roster)) return null
    val currentBody = current.signed.body.fromBase64Url() ?: return null
    if (roster.previous != sha256(rosterBytes(currentBody)).toBase64Url()) return null
    // The signer's key comes from the roster we trust, never from the new one.
    return VerifiedRoster(roster, signed).takeIf { isSignedBy(current.roster, signed, body, roster.signerId) }
}

private fun isSignedBy(
    trusted: Roster,
    signed: SignedRoster,
    body: ByteArray,
    signerId: String = trusted.signerId,
): Boolean {
    val signKey = signKeyOf(trusted, signerId) ?: return false
    return verifySignature(signKey, signed.signature, rosterBytes(body))
}

private fun signKeyOf(roster: Roster, signerId: String): String? =
    if (signerId == RECOVERY_SIGNER) roster.recovery?.signKey
    else roster.devices.find { it.deviceId == signerId }?.signKey

private fun hasValidDevices(roster: Roster): Boolean {
    if (roster.devices.size !in 1..MAX_DEVICES) return false
    val keys = roster.devices.flatMap { listOf(it.signKey, it.agreeKey) } +
        listOfNotNull(roster.recovery?.signKey, roster.recovery?.agreeKey, roster.inbox?.publicKey)
    return roster.devices.distinctBy { it.deviceId }.size == roster.devices.size &&
        keys.distinct().size == keys.size
}

/** The rules of `checkRosterChange` in packages/core. */
private fun mayFollow(current: Roster, next: Roster): Boolean {
    if (next.spaceId != current.spaceId || next.revision != current.revision + 1) return false
    if (signKeyOf(current, next.signerId) == null) return false
    // A device that leaves would know the key made for the devices that stay.
    if (signKeyOf(next, next.signerId) == null || !hasValidDevices(next)) return false

    var isRemoved = false
    for (device in current.devices) {
        val kept = next.devices.find { it.deviceId == device.deviceId }
        if (kept == null) isRemoved = true
        else if (kept.signKey != device.signKey || kept.agreeKey != device.agreeKey) return false
    }
    val recovery: RecoveryKeys? = current.recovery
    val isRecoveryReplaced = recovery != null && recovery != next.recovery

    if (next.epoch != current.epoch && next.epoch != current.epoch + 1) return false
    val isRotated = next.epoch != current.epoch
    if ((isRemoved || isRecoveryReplaced) && !isRotated) return false
    if (isRotated == (next.keyCheck == current.keyCheck)) return false
    // A removed device knows the old inbox key. Also, the new space key cannot unwrap it.
    val inbox = next.inbox
    return !(isRotated && inbox != null && inbox.publicKey == current.inbox?.publicKey)
}
