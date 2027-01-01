package app.perdolet.ui

import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.*
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp as mix
import kotlin.math.*

// The doctor who examines the car while the app is busy. Every scene begins and ends with the same pose, so they follow
// one another without a seam. Sizes are in the units of a 388 x 198 picture whose top is at 24; time is in seconds from the start of a scene.

private const val WIDE = 388f
private const val HIGH = 198f
private const val GROUND = 204f
private const val LONGER = 26f // added between the wheels
private const val TAU = (PI * 2).toFloat()
private const val HALF = PI.toFloat()

private enum class Face { CALM, ASLEEP, SHOCKED, SOUR, KNOCKED }
private enum class Ink { LINE, DIM, CARD, BODY, GLASS, TYRE, OK, GAS, WATCH, BAD, ACCENT, LAMP, BUBBLE }

private fun rise(t: Float, a: Float, b: Float): Float { val k = ((t - a) / (b - a)).coerceIn(0f, 1f); return k * k * (3 - 2 * k) }
private fun span(t: Float, a: Float, b: Float, soft: Float = .2f) = rise(t, a, a + soft) * (1 - rise(t, b - soft, b))
private fun part(t: Float, a: Float, b: Float) = ((t - a) / (b - a)).coerceIn(0f, 1f)
private fun pts(vararg v: Int) = List(v.size / 2) { Offset(v[it * 2].toFloat(), v[it * 2 + 1].toFloat()) }
private fun between(a: Offset, b: Offset, k: Float) = Offset(mix(a.x, b.x, k), mix(a.y, b.y, k))

/** Joints: front foot, knee, hip, knee, back foot, neck, elbow, hand with the stethoscope, elbow, free hand, head. */
private class Pose(val at: List<Offset>, val tilt: Float = 0f, val dir: Int = 1) {
    fun move(f: (Int, Offset) -> Offset) = Pose(at.mapIndexed(f), tilt, dir)
    fun shift(x: Float, y: Float = 0f) = move { _, p -> Offset(p.x + x, p.y + y) }
    fun to(b: Pose, k: Float) = Pose(List(at.size) { between(at[it], b.at[it], k) }, mix(tilt, b.tilt, k), if (k < .5f) dir else b.dir)
    fun lean(a: Float, o: Offset) = Pose(at.map { Offset(o.x + (it.x - o.x) * cos(a) - (it.y - o.y) * sin(a), o.y + (it.x - o.x) * sin(a) + (it.y - o.y) * cos(a)) }, tilt + a, dir)
}
private val STAND = Pose(pts(130,204, 129,181, 121,158, 113,181, 107,204, 126,118, 141,137, 164,131, 108,134, 117,151, 131,95))
private val PEEK = Pose(pts(120,204, 120,182, 94,160, 94,183, 86,204, 124,146, 142,153, 160,140, 112,164, 119,178, 139,160), .35f)
private val BLOWN = Pose(pts(108,158, 90,150, 66,162, 88,172, 110,178, 52,126, 76,114, 94,96, 32,112, 18,92, 44,104), -.5f)
private val SIT = Pose(pts(108,204, 88,174, 60,190, 82,180, 98,204, 47,158, 66,166, 70,142, 30,176, 24,202, 46,135), -.25f)
private val UP = Pose(pts(108,204, 107,181, 99,158, 91,181, 85,204, 101,118, 120,128, 132,108, 84,135, 94,151, 104,95), -.1f)
private val TAP = Pose(pts(128,204, 129,181, 106,164, 106,185, 98,204, 126,130, 142,140, 160,134, 132,152, 146,160, 135,109), .2f)
private val SHIN = Pose(pts(130,182, 140,162, 112,159, 108,182, 106,204, 110,119, 130,138, 136,162, 104,142, 126,170, 115,96), .1f)
private val STIFF = Pose(pts(126,204, 125,181, 121,158, 117,181, 113,204, 121,117, 142,114, 163,112, 100,114, 79,112, 121,92))
private val LEAN = Pose(pts(108,204, 110,182, 114,160, 98,183, 92,204, 140,128, 150,146, 162,152, 132,150, 136,172, 158,119), .75f)
private val JUMP = Pose(pts(134,178, 138,166, 116,146, 102,164, 92,180, 116,106, 138,92, 148,72, 96,92, 84,72, 119,83), -.2f)
private val DIVE = Pose(pts(412,158, 398,140, 378,119, 400,128, 416,138, 356,146, 352,140, 352,136, 348,140, 346,138, 348,160), .9f, -1)
private val SHOW = Pose(pts(398,204, 399,181, 407,158, 415,181, 421,204, 402,118, 390,132, 398,146, 384,108, 372,90, 397,95), 0f, -1)
private fun walk(x: Float, dir: Int, t: Float): Pose {
    val s = sin(t * 11); val c = cos(t * 11); val b = abs(s) * 2
    return Pose(listOf(
        Offset(x + s * 17, GROUND - max(0f, c) * 7), Offset(x + s * 11 + dir * 4, 182f), Offset(x, 158 - b), Offset(x - s * 11 + dir * 4, 182f), Offset(x - s * 17, GROUND - max(0f, -c) * 7),
        Offset(x + dir * 3, 118 - b), Offset(x - s * 9, 136f), Offset(x - s * 13 + dir * 6, 150f), Offset(x + s * 9, 136f), Offset(x + s * 13 + dir * 6, 150f), Offset(x + dir * 6, 95 - b),
    ), 0f, dir)
}
private fun track(t: Float, vararg keys: Pair<Float, Pose>): Pose {
    val i = keys.indexOfLast { t >= it.first }.coerceAtLeast(0)
    return if (i == keys.lastIndex) keys[i].second else keys[i].second.to(keys[i + 1].second, rise(t, keys[i].first, keys[i + 1].first))
}

/** One moment of a scene: what the doctor and the car are doing. */
private class Moment(val t: Float) {
    var pose = STAND; var face = Face.CALM; var hair = 0f; var listening = true; var behind = false; var hammer = 0f; var swing = 0f; var bolt = false
    var camera = 0f; var hop = 0f; var push = 0f; var strain = 0f; var lid = 0f; var eye = 1f; var smile = 0f; var look = -1; var bonnet = 0f; var chew = 0f; var kick = 0f
    val extra = mutableListOf<Artist.() -> Unit>()
}
private class Scene(val length: Float, vararg val says: Pair<Float, T>, val play: Moment.() -> Unit)

private val SCENES = listOf(
    Scene(11.4f, 0f to S.toonBreathe, 2.9f to S.toonPeek, 5f to S.toonPuff, 6.6f to S.toonFresh, 9.2f to S.toonHumour) {
        val boom = 5f; val d = t - boom
        pose = track(t, 0f to STAND, 2.4f to STAND, 3.2f to PEEK, boom to PEEK, boom + .25f to BLOWN, boom + .7f to SIT, 8.3f to SIT, 9f to UP, 10.6f to UP, 11.4f to STAND)
        strain = rise(t, 3.8f, 4.95f) * (1 - rise(t, boom, boom + .12f)); lid = strain; smile = span(t, boom + .1f, 8.6f) - strain
        push = strain * sin(t * 70) + if (d > 0) 16 * rise(d, 0f, .1f) * exp(-d * 2.5f) else 0f
        hop = if (d > 0) max(0f, sin(d * 12)) * 9 * exp(-d * 4) else 0f
        hair = span(t, boom, 10.8f); listening = d < -.05f || t > 11.2f
        face = when { d <= 0 -> Face.CALM; d < .7f -> Face.SHOCKED; t < 8.4f -> Face.SOUR; else -> Face.CALM }
        if (t > 6 && t < 8.3f) { val w = sin(t * 16) * span(t, 6f, 8.3f); pose = pose.move { i, p -> when (i) { 7 -> p.copy(x = p.x + w * 10); 6 -> p.copy(x = p.x + w * 3); else -> p } } }
        if (d > 0) extra += { gas(d) }
    },
    Scene(17.2f, 0f to S.toonBonnet, 2.6f to S.toonSpare, 4.5f to S.toonUseless, 6.5f to S.toonAlso, 8.7f to S.toonWhose, 12f to S.toonLighter) {
        val out = 12f; val far = 412f; val near = 122f
        pose = when {
            t < .5f -> STAND.to(walk(near, 1, t), rise(t, 0f, .5f)); t < 2.3f -> walk(mix(near, far, part(t, .5f, 2.3f)), 1, t); t < 3 -> walk(far, 1, t).to(SHOW, rise(t, 2.3f, 2.7f))
            t < 14.4f -> track(t, 3f to SHOW, 3.5f to DIVE, 11.3f to DIVE, out to SHOW); t < 14.8f -> SHOW.to(walk(far, -1, t), rise(t, 14.4f, 14.8f))
            t < 16.7f -> walk(mix(far, near, part(t, 14.8f, 16.7f)), -1, t); else -> walk(near, -1, t).to(STAND, rise(t, 16.7f, 17.2f))
        }
        val inside = t > 3.5f && t < 11.3f
        behind = t > .3f && t < 16.8f; camera = rise(t, .6f, 2.4f) * (1 - rise(t, 14.9f, 16.7f)) * 118; listening = false
        bonnet = rise(t, 2.5f, 2.9f) * (1 - rise(t, 14.1f, 14.3f)); chew = if (inside) abs(sin(t * 5)) * .1f else 0f; hop = if (t > 14.28f && t < 14.7f) sin((t - 14.28f) * 7.5f) * 5 else 0f
        look = if (t > 1.4f && t < 15.8f) 1 else -1; eye = if (inside) 1.25f else 1f; smile = if (inside) -.6f else span(t, 11.5f, 16f); hair = span(t, 11.3f, 15.6f, .3f) * .6f
        if (inside) {
            val a = sin(t * 13); val b = cos(t * 11); push = sin(t * 26) * .5f
            pose = pose.move { i, p -> p.copy(y = p.y + when (i) { 0 -> a * 9; 1 -> a * 4; 2 -> sin(t * 6) * 1.5f; 3 -> -b * 4; 4 -> -b * 9; else -> 0f }) }
        }
        for (i in 0..6) { val a = t - (4.3f + i * .98f); if (a > 0) extra += { thrown(i, a, 1 - rise(t, 14.8f, 16f)) } }
        bolt = t > 12.2f && t < 14.3f
    },
    Scene(8.4f, 0f to S.toonReflex, 1.8f to S.toonKnock, 3.95f to S.toonOuch, 6.1f to S.toonKicks) {
        val blow = 3.9f; val d = t - blow
        val hit = if (t > 1.9f && d < 0) max(0f, sin((t - 1.9f) * TAU / .66f)).pow(3) else 0f
        pose = track(t, 0f to STAND, .9f to STAND, 1.7f to TAP, blow to TAP, blow + .18f to SHIN, 7.2f to SHIN, 8.2f to STAND)
        hammer = span(t, .9f, blow + .1f, .5f); swing = hit
        if (t > 1.7f && d < 0) pose = pose.move { i, p -> if (i == 9) Offset(p.x - (1 - hit) * 8, p.y - (1 - hit) * 12) else p }
        if (hit > .8f) extra += { spark(170f, 164f) }
        if (d > .05f && d < .5f) extra += { spark(146f, 182f) }
        kick = if (d > 0) rise(d, 0f, .1f) * (1 - rise(d, .3f, .8f)) else 0f; hop = kick * 5; lid = if (t > 1.9f && d < 0) .25f else 0f; eye = if (d > 0 && d < 2) 1.25f else 1f; smile = span(t, blow + .4f, 7.6f)
        if (d > .18f) pose = pose.shift(-min(d, 7.2f - blow) * 4 * (1 - rise(t, 7.2f, 8.2f)), if (t < 7.2f) -abs(sin(d * 7)) * 12 * (1 - rise(t, 6.4f, 7.1f)) else 0f)
        face = if (d > 0 && t < 7.2f) Face.SOUR else Face.CALM; listening = t < 1.2f || t > 7.9f
    },
    Scene(8.6f, 0f to S.toonCurrent, 2.3f to S.toonBuzz, 4.5f to S.toonThere, 6.6f to S.toonCoffee) {
        val on = t > 2.2f && t < 4.1f; val q = floor(t * 22)
        pose = track(t, 0f to STAND, 2.2f to STAND, 2.28f to STIFF, 6.2f to STIFF, 7f to UP, 7.8f to UP, 8.6f to STAND)
        if (on) { val p = pose.move { i, p -> Offset(p.x + sin(q * 7 + i * 5) * 3, p.y + if (i < 5 && i != 2) 0f else cos(q * 5 + i * 3) * 3) }; pose = Pose(p.at, sin(q * 9) * .2f); extra += { bolts(q) } }
        if (t >= 4.1f && t < 6.2f) pose = pose.lean(-sin((t - 4.1f) * 4.4f) * .2f * exp(-(t - 4.1f) * .5f) * (1 - rise(t, 5.8f, 6.2f)), Offset(118f, GROUND))
        if (t > 4.1f && t < 6.6f) extra += { smoke(t - 4.1f) }
        hair = rise(t, 2.2f, 2.3f) * (1 - rise(t, 6.3f, 7f)) * 1.3f; face = if (on) Face.SHOCKED else if (t >= 4.1f && t < 6.3f) Face.KNOCKED else Face.CALM
        eye = if (on) 1.35f else 1f; smile = if (on) 0f else span(t, 4.1f, 7.5f); lid = if (t > 4.1f && t < 7) .3f else 0f; listening = t < 6.2f || t > 8.4f
    },
    Scene(9.6f, 0f to S.toonSleeps, 3f to S.toonSnore, 6.6f to S.toonWho, 8.2f to S.toonListen) {
        val pop = 6.5f; val d = t - pop; val asleep = rise(t, .3f, 1f) * (1 - rise(t, pop - .02f, pop)); val breath = sin(t * 2.6f)
        pose = track(t, 0f to STAND, 2f to STAND, 3.4f to LEAN, pop to LEAN, pop + .2f to JUMP, pop + .55f to STAND)
        lid = asleep; strain = asleep * (.25f + .25f * breath); hop = if (d > 0) max(0f, sin(d * 11)) * 8 * exp(-d * 3) else 0f; hair = span(t, pop, pop + 1.6f, .3f)
        face = if (t > 2.6f && d < 0) Face.ASLEEP else if (d >= 0 && d < 1.4f) Face.SHOCKED else Face.CALM; eye = if (d > 0 && d < 1.3f) 1.4f else 1f; listening = d < -3.6f || d > 1.6f
        if (t > 1 && d < 0) { extra += { bubble(rise(t, 1f, pop) * 17 * (.72f + .28f * breath)) }; extra += { snore(t, asleep) } }
        if (d > 0 && d < .3f) extra += { burst(d / .3f) }
    },
)

private val BODY = pts(175,178, 170,170, 171,154, 176,142, 177,122, 184,99, 181,92, 190,88, 226,82, 260,83, 284,94, 304,113)
private val RAIL = pts(196,84, 226,78, 256,79, 262,83)
private val GLASS = pts(189,115, 194,99, 205,93, 232,89, 258,90, 275,99, 290,115)
private val SEAMS = listOf(pts(207,93, 206,115), pts(240,89, 241,115, 242,150, 236,176), pts(247,125, 258,125), pts(213,125, 223,125))
private val FAINT = listOf(pts(288,118, 288,152, 283,172), pts(206,118, 205,142, 222,160))
private val MIRROR = pts(291,113, 284,112, 281,106, 287,103, 294,106, 295,112)
private val TAIL = pts(177,121, 190,119, 188,130, 176,134)
private val PIPE = pts(173,175, 161,175, 161,181, 173,181)

private class Artist(private val scope: DrawScope, private val inks: Map<Ink, Color>) {
    fun line(p: List<Offset>, ink: Ink = Ink.LINE, w: Float = 2.4f, fill: Ink? = null, closed: Boolean = false, sharp: Boolean = false, alpha: Float = 1f) {
        if (alpha <= 0 || p.size < 2) return
        val path = Path().apply { moveTo(p[0].x, p[0].y) }
        if (sharp || p.size < 3) for (i in 1..p.lastIndex) path.lineTo(p[i].x, p[i].y) else curve(path, p, closed)
        if (closed) path.close()
        if (fill != null) scope.drawPath(path, inks.getValue(fill), alpha)
        scope.drawPath(path, inks.getValue(ink), alpha, Stroke(w, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
    /** A smooth line through all the points, without loops where they lie close together. */
    private fun curve(path: Path, p: List<Offset>, closed: Boolean) {
        val n = p.size
        fun at(i: Int) = if (closed) p[(i + n) % n] else p[i.coerceIn(0, n - 1)]
        fun gap(a: Offset, b: Offset) = max(.05f, sqrt(hypot(a.x - b.x, a.y - b.y)))
        for (i in 0 until if (closed) n else n - 1) {
            val a = at(i - 1); val b = at(i); val c = at(i + 1); val d = at(i + 2); val x = gap(a, b); val y = gap(b, c); val z = gap(c, d)
            val one = (c * (x * x) - a * (y * y) + b * (2 * x * x + 3 * x * y + y * y)) / (3 * x * (x + y))
            val two = (b * (z * z) - d * (y * y) + c * (2 * z * z + 3 * z * y + y * y)) / (3 * z * (z + y))
            path.cubicTo(one.x, one.y, two.x, two.y, c.x, c.y)
        }
    }
    fun ring(c: Offset, r: Float, ink: Ink = Ink.LINE, w: Float = 2f, fill: Ink? = null, ry: Float = r, alpha: Float = 1f) {
        if (alpha <= 0) return
        val at = Offset(c.x - r, c.y - ry); val size = androidx.compose.ui.geometry.Size(r * 2, ry * 2)
        if (fill != null) scope.drawOval(inks.getValue(fill), at, size, alpha)
        scope.drawOval(inks.getValue(ink), at, size, alpha, Stroke(w))
    }

    fun draw(m: Moment) = with(scope) {
        translate(-m.camera, -24f) {
            line(listOf(Offset(4f, 204.5f), Offset(150f, 204f), Offset(300f, 204.6f), Offset(520f, 204f)), Ink.DIM, 1.6f)
            line(pts(20,211, 46,211), Ink.DIM, 1.6f); line(pts(300,212, 338,212), Ink.DIM, 1.6f); line(pts(408,211, 430,211), Ink.DIM, 1.6f)
            if (m.behind) doctor(m)
            car(m)
            if (!m.behind) doctor(m)
            if (m.bolt) piece(6, Offset(370f, 79f), .3f, 1f)
            m.extra.forEach { it() }
        }
    }

    private fun car(m: Moment) {
        val t = m.t; val swell = sin(t * 2.6f) * .01f + m.strain * .07f; val cx = m.push; val cy = -m.hop
        fun c(p: Offset): Offset { val x = p.x + LONGER * part(p.x, 212f, 316f); val k = if (p.y < 178) (178 - p.y) * swell else 0f; return Offset(x + cx + (x - 275) * swell * .3f, p.y - k + cy) }
        fun c(x: Float, y: Float) = c(Offset(x, y))
        fun c(l: List<Offset>) = l.map { c(it) }
        fun arch(x: Float, a: Float, b: Float) = List(8) { val k = mix(a, b, it / 7f); Offset(x + cos(k) * 21.5f + cx, 186 + sin(k) * 21.5f + cy) }
        if (m.bonnet > .01f) {
            val a = mix(.235f, -1.25f - m.chew, m.bonnet); val o = c(305f, 113f)
            fun q(x: Float, y: Float) = Offset(o.x + x * cos(a) - y * sin(a), o.y + x * sin(a) + y * cos(a))
            line(listOf(q(0f, 0f), q(16f, -4f), q(36f, -3f), q(47f, 2f), q(45f, 6f), q(0f, 4f)), fill = Ink.CARD, closed = true)
            line(listOf(c(324f, 119f), q(27f, 4f)), w = 1.6f)
        }
        val open = if (m.bonnet > .3f) 3f else 0f
        line(c(BODY + listOf(Offset(330f, 116 + open), Offset(346f, 123 + open)) + pts(353,136, 354,152, 355,166, 349,180)) + arch(316 + LONGER, -.25f, -2.95f) + c(262f, 181f) + arch(212f, -.2f, -2.85f), w = 2.6f, fill = Ink.BODY, closed = true)
        line(c(RAIL), w = 2f); line(c(GLASS), w = 2f, fill = Ink.GLASS, closed = true)
        SEAMS.forEach { line(c(it), w = 2f) }; FAINT.forEach { line(c(it), w = 1.6f) }
        line(c(pts(182,137, 250,132, 326,134)), Ink.DIM, 1.2f); line(c(pts(240,172, 291,172)), Ink.DIM, 2f); line(c(pts(344,144, 354,144)), Ink.DIM, 1.6f)
        line(c(MIRROR), w = 2f, fill = Ink.BODY, closed = true); line(c(TAIL), w = 1.8f, fill = Ink.BAD, closed = true); line(c(PIPE), w = 2f, fill = Ink.CARD, closed = true, sharp = true)
        wheel(Offset(212 - 34 * m.kick + cx * .6f, 186 - 8 * m.kick + cy)); wheel(Offset(316 + LONGER + cx * .6f, 186 + cy))
        // a headlight that watches the doctor and a bumper that smiles
        val lid = if (t % 3.3f > 3.15f) 1f else m.lid; val e = c(337f, 136f); val r = 9 * m.eye; val ry = r * .85f
        ring(e, r, w = 2.2f, fill = Ink.LAMP, ry = ry)
        if (lid < .75f) ring(Offset(e.x + m.look * 3.5f, e.y - if (m.bonnet > .5f) 3 else 0), 2.6f, w = 1f, fill = Ink.LINE)
        if (lid > .75f) line(listOf(Offset(e.x - r, e.y), Offset(e.x, e.y + 3), Offset(e.x + r, e.y)), w = 2.2f)
        else if (lid > .05f) { val y = e.y - ry + lid * ry * 1.1f; line(listOf(Offset(e.x - r, y), Offset(e.x + r, y)), w = 2.2f) }
        line(listOf(c(327f, 159 - m.smile * 3), c(340f, 159 + m.smile * 5), c(353f, 157 - m.smile * 3)), w = 2.2f)
        if (m.strain > .55f) for (p in pts(326,104, 318,98)) { val q = c(p); line(listOf(q, Offset(q.x - 2, q.y + 5), Offset(q.x + 2, q.y + 5)), Ink.ACCENT, 1.6f, closed = true) }
    }
    private fun wheel(o: Offset) {
        ring(o, 18f, w = 2.4f, fill = Ink.TYRE); ring(o, 11.5f, w = 1.8f, fill = Ink.CARD)
        for (i in 0..4) { val a = i * TAU / 5 - HALF / 2; line(listOf(Offset(o.x + cos(a) * 2.5f, o.y + sin(a) * 2.5f), Offset(o.x + cos(a) * 11, o.y + sin(a) * 11)), w = 1.8f) }
    }

    private fun doctor(m: Moment) {
        val (footF, kneeF, hip, kneeB, footB) = m.pose.at; val neck = m.pose.at[5]; val elbow = m.pose.at[6]; val hand = m.pose.at[7]; val elbow2 = m.pose.at[8]; val hand2 = m.pose.at[9]; val head = m.pose.at[10]
        val dir = m.pose.dir; val side = dir.toFloat()
        fun leg(f: Offset, k: Offset) {
            line(listOf(hip, k, f), w = 2.6f)
            val a = if (f.y > GROUND - 8) 0f else atan2(f.y - k.y, f.x - k.x) - HALF / 2 * side
            fun q(x: Float, y: Float) = Offset(f.x + (x * cos(a) - y * sin(a) * side) * side, f.y + x * sin(a) * side + y * cos(a))
            line(listOf(q(-3f, -4f), q(4f, -5f), q(10f, -1f), q(10f, 1f), q(-3f, 1f)), w = 1.6f, fill = Ink.LINE, closed = true)
        }
        leg(footB, kneeB); leg(footF, kneeF)
        line(listOf(Offset(neck.x - side * 3, neck.y + 5), elbow2, hand2), w = 2.6f); ring(hand2, 2.6f, fill = Ink.CARD)
        if (m.hammer > .05f) {
            val a = mix(-1.5f, .35f, m.swing)
            fun q(x: Float, y: Float) = Offset(hand2.x + (x * cos(a) - y * sin(a)) * m.hammer, hand2.y + (x * sin(a) + y * cos(a)) * m.hammer)
            line(listOf(q(-4f, 0f), q(17f, 0f))); line(listOf(q(14f, -7f), q(20f, -5f), q(20f, 5f), q(14f, 7f)), w = 2f, fill = Ink.BAD, closed = true)
        }
        // the coat follows the back and then the knees
        fun unit(o: Offset): Offset { val l = o.getDistance(); return if (l < .01f) Offset(0f, 1f) else o / l }
        fun at(o: Offset, a: Offset, k: Float, s: Float) = Offset(o.x + a.x * k - a.y * s, o.y + a.y * k + a.x * s)
        val back = unit(hip - neck); val hem = unit(back * .45f + unit((kneeF + kneeB) / 2f - hip))
        line(listOf(at(neck, back, 1f, 5f), at(neck, back, 6f, 9f), at(hip, back, -6f, 8f), at(hip, hem, 14f, 13f), at(hip, hem, 15f, 0f), at(hip, hem, 14f, -13f), at(hip, back, -6f, -8f), at(neck, back, 6f, -9f), at(neck, back, 1f, -5f)), fill = Ink.CARD, closed = true)
        line(listOf(at(neck, back, 3f, -side * 2), at(hip, back, -4f, -side * 3), at(hip, hem, 13f, -side * 4)), w = 1.6f)
        line(listOf(at(neck, back, 19f, side * 3.5f), at(neck, back, 25f, side * 3.5f)), Ink.BAD, 2f); line(listOf(at(neck, back, 22f, side * 3.5f - 3), at(neck, back, 22f, side * 3.5f + 3)), Ink.BAD, 2f)
        // head
        val a = m.pose.tilt * side
        fun h(x: Float, y: Float) = Offset(head.x + x * side * cos(a) - y * sin(a), head.y + x * side * sin(a) + y * cos(a))
        line(listOf(h(0f, 13f), Offset(neck.x, neck.y + 2)), w = 2.6f)
        line(listOf(h(-4f, 13.5f), h(-11f, 9f), h(-14f, 0f), h(-11f, -9f), h(-2f, -14f), h(8f, -11f), h(13f, -4f), h(17.5f, 1f), h(13.5f, 4f), h(12f, 9f), h(5f, 13.5f)), fill = Ink.CARD, closed = true)
        fun tuft(x: Float, y: Float, up: Float) { val n = 5 + m.hair * 9; val b = mix(-2.6f, up, min(1f, m.hair)); line(listOf(h(x, y), h(x + cos(b) * n, y + sin(b) * n)), w = 2f) }
        tuft(-12f, -7f, -2.5f); tuft(-8f, -11f, -2.15f); tuft(-3f, -13.5f, -1.75f); tuft(2f, -13.5f, -1.4f)
        line(listOf(h(-13f, -4f), h(0f, -7.5f), h(11f, -7f)), w = 1.6f); ring(h(8f, -10f), 4.2f, fill = Ink.CARD)
        when (m.face) {
            Face.CALM -> { ring(h(6f, -1f), 1.3f, w = 1.6f, fill = Ink.LINE); line(listOf(h(4f, 7f), h(7.5f, 9.5f), h(11f, 6.5f)), w = 1.8f) }
            Face.ASLEEP -> { line(listOf(h(3f, -1f), h(6.5f, 1f), h(10f, -1f)), w = 1.8f); ring(h(8f, 8f), 1.8f, w = 1.6f) }
            Face.SHOCKED -> { ring(h(6f, -1f), 3f, w = 1.6f, fill = Ink.CARD); ring(h(7f, 8f), 2.4f, w = 1.8f) }
            Face.SOUR -> { line(listOf(h(3f, -3f), h(6.5f, -.5f), h(3f, 2f)), w = 1.8f, sharp = true); line(listOf(h(4f, 9f), h(6.5f, 7f), h(9f, 9f), h(11f, 7f)), w = 1.8f) }
            Face.KNOCKED -> { line(listOf(h(3f, -3f), h(8f, 2f)), w = 1.8f); line(listOf(h(8f, -3f), h(3f, 2f)), w = 1.8f); line(listOf(h(4f, 8f), h(11f, 8f)), w = 1.8f) }
        }
        // stethoscope
        val end = if (m.listening) Offset(hand.x + 6, hand.y) else Offset(neck.x + side * 9 + back.x * 22, neck.y + 26 * max(.3f, back.y))
        val chest = Offset(neck.x + side * 6, neck.y + 14)
        line(listOf(h(-7f, 2f), h(-8f, 10f), Offset(neck.x - side * 2, neck.y + 6), chest, between(chest, end, .55f).let { it.copy(y = it.y + if (m.listening) 16 else 6) }, end), Ink.ACCENT, 2.2f)
        line(listOf(Offset(neck.x + side, neck.y + 5), elbow, hand), w = 2.6f); ring(hand, 2.6f, fill = Ink.CARD); ring(end, 3.6f, Ink.ACCENT, 2.2f, Ink.CARD)
    }

    private fun cloud(x: Float, y: Float, r: Float, alpha: Float) = line(List(40) { val a = it / 40f * TAU; val k = r * (.8f + .26f * abs(sin(a * 3))); Offset(x + cos(a) * k * 1.2f, y + sin(a) * k * .86f) }, Ink.OK, 2.2f, Ink.GAS, closed = true, alpha = alpha)
    fun gas(a: Float) {
        val g = 1 - exp(-a * 5); val seen = 1 - rise(a, 2.2f, 3.6f)
        cloud(140 - g * 18 - a * 8, 168 - a * 9, 7 + 12 * g, seen); cloud(112 - g * 16 - a * 12, 156 - a * 17, 6 + 17 * g, seen); cloud(92 - g * 10 - a * 9, 176 - a * 7, 4 + 9 * g, seen)
        if (a < .8f) for (y in listOf(-8f, 0f, 8f)) line(listOf(Offset(156 - a * 40, 178 + y * (.6f + a)), Offset(138 - a * 60, 178 + y * (1 + a * 2))), Ink.OK, 2f, alpha = 1 - a / .8f)
    }
    fun spark(x: Float, y: Float) { for (i in 0..4) { val q = HALF * (.75f + i / 8f); line(listOf(Offset(x + cos(q) * 7, y + sin(q) * 7), Offset(x + cos(q) * 14, y + sin(q) * 14)), Ink.WATCH, 2.2f) } }
    fun bolts(q: Float) { for (i in 0..3) { val a = i * 1.5f + q * .7f; val x = 121 + cos(a) * 40; val y = 132 + sin(a) * 46; line(listOf(Offset(x - 5, y - 9), Offset(x + 2, y - 2), Offset(x - 3, y + 1), Offset(x + 5, y + 10)), Ink.WATCH, sharp = true) } }
    fun smoke(a: Float) { for (i in 0..2) line(List(4) { Offset(112 + i * 9 + sin(it * 1.6f + a * 5 + i) * 3, 74 - a * 12 - i * 5 - it * 6) }, Ink.DIM, 1.8f, alpha = 1 - rise(a, 1.2f, 2.4f)) }
    fun bubble(r: Float) {
        ring(Offset(160 - r, 178f), max(1f, r), Ink.ACCENT, 2f, Ink.BUBBLE)
        if (r > 6) line(listOf(Offset(160 - r * 1.55f, 178 - r * .25f), Offset(160 - r * 1.35f, 178 - r * .55f), Offset(160 - r, 178 - r * .68f)), Ink.ACCENT, 1.6f)
    }
    fun burst(a: Float) { for (i in 0..7) { val q = i * HALF / 4; line(listOf(Offset(145 + cos(q) * (14 + a * 8), 178 + sin(q) * (14 + a * 8)), Offset(145 + cos(q) * (19 + a * 12), 178 + sin(q) * (19 + a * 12))), Ink.ACCENT, 2f, alpha = 1 - a) } }
    fun snore(t: Float, seen: Float) { for (i in 0..2) { val k = (t * .42f + i / 3f) % 1f; val x = 342 + k * 22 + sin(k * 9) * 4; val y = 104 - k * 64; val r = 4 + k * 6; line(listOf(Offset(x - r, y - r), Offset(x + r, y - r), Offset(x - r, y + r), Offset(x + r, y + r)), Ink.ACCENT, 2.2f, sharp = true, alpha = span(k, 0f, 1f) * seen) } }

    /** A useless part leaves the engine bay, lands in front of the car, bounces once and lies there. */
    fun thrown(i: Int, age: Float, seen: Float) {
        val fly = .85f; val roll = .35f; val land = floatArrayOf(424f, 466f, 440f, 490f, 408f, 452f, 478f)[i]; val rest = floatArrayOf(.4f, 0f, -1.4f, -.3f, 0f, 1.5f, 1.2f)[i]; val floor = GROUND - 9
        val turn = rest - TAU * (1 + i % 2) * (1 - part(age, 0f, fly + roll)) * if (i % 2 == 0) -1 else 1
        val at = if (age < fly) { val k = age / fly; Offset(mix(350f, land - 10, k), mix(112f, floor, k) - 4 * k * (1 - k) * 78) } else { val k = part(age, fly, fly + roll); Offset(land - 10 + 10 * k, floor - 4 * k * (1 - k) * 12) }
        piece(i, at, turn, seen)
    }
    private fun piece(i: Int, o: Offset, a: Float, seen: Float) {
        fun q(u: Float, v: Float) = Offset(o.x + u * cos(a) - v * sin(a), o.y + u * sin(a) + v * cos(a))
        fun shape(vararg v: Float, ink: Ink = Ink.LINE, fill: Ink? = null, sharp: Boolean = false, w: Float = 2f) = line(List(v.size / 2) { q(v[it * 2], v[it * 2 + 1]) }, ink, w, fill, fill != null, sharp, seen)
        when (i) {
            0 -> line(List(13) { q(-11 + it * 1.85f, if (it % 2 == 1) -5f else 5f) }, w = 2f, alpha = seen) // spring
            1 -> { line(List(32) { val r = if (it % 4 < 2) 10 else 7; val b = it * HALF / 16; q(cos(b) * r, sin(b) * r) }, w = 2f, fill = Ink.CARD, closed = true, sharp = true, alpha = seen); ring(o, 3f, alpha = seen) } // gear
            2 -> { shape(-7f, -11f, 0f, -11f, 1f, -1f, 9f, 2f, 11f, 8f, -7f, 8f, fill = Ink.CARD); shape(-7f, 4f, 10f, 5f) } // boot
            3 -> { shape(-7f, 0f, 9f, 0f); for (u in listOf(-3f, 1f, 5f)) shape(u, -4.5f, u, 4.5f); shape(-7f, 0f, -12f, -5f, -12f, 5f, fill = Ink.CARD, sharp = true); shape(9f, -4f, 15f, 0f, 9f, 4f, fill = Ink.CARD) } // fish bone
            4 -> { shape(-10f, 6f, -11f, -1f, -4f, 1f, -2f, -9f, 5f, -11f, 8f, -6f, 6f, -1f, 9f, 5f, 2f, 8f, fill = Ink.LAMP); shape(8f, -7f, 13f, -5f, 8f, -4f, ink = Ink.WATCH); ring(q(4f, -7f), .9f, w = 1f, fill = Ink.LINE, alpha = seen) } // rubber duck
            5 -> { shape(-9f, -7f, 7f, -7f, 6f, 7f, -8f, 7f, fill = Ink.CARD); shape(7f, -4f, 13f, -3f, 12f, 4f, 6f, 4f) } // mug
            else -> { shape(-4f, -9f, 4f, -9f, 4f, -4f, -4f, -4f, fill = Ink.CARD, sharp = true); shape(0f, -4f, 0f, 11f, w = 3.4f); shape(-3f, 2f, 3f, 0f); shape(-3f, 6f, 3f, 4f) } // bolt
        }
    }
}

/** Another scene every time the cartoon opens, so that short jobs do not always show the same one. */
private var opening = 0

/** [still] shows one moment of one scene instead of playing. */
@Composable
fun Cartoon(color: String, modifier: Modifier = Modifier, still: Pair<Int, Float>? = null) {
    val p = LocalPalette.current; val calm = calmMotion()
    var at by remember { mutableStateOf(still ?: (if (calm) 0 to 1f else opening++ % SCENES.size to 0f)) }
    if (still == null && !calm) LaunchedEffect(Unit) {
        var last = 0L
        while (true) withInfiniteAnimationFrameNanos { now: Long ->
            val step = if (last == 0L) 0f else ((now - last) / 1e9f).coerceAtMost(.1f); last = now
            val (n, t) = at; val next = t + step
            at = if (next < SCENES[n].length) n to next else (n + 1) % SCENES.size to next - SCENES[n].length
        }
    }
    val words by remember { derivedStateOf { val (n, t) = at; SCENES[n].says.last { it.first <= t }.second } }
    val paint = (PAINTS.firstOrNull { it.id == color } ?: PAINTS.first { it.id == OUR_COLOR }).color; val grey = (paint.red + paint.green + paint.blue) / 3
    fun strong(v: Float) = (grey + (v - grey) * 2.2f).coerceIn(0f, 1f) // the thin lines need a lighter body, and a lighter tone needs more colour
    val body = lerp(p.card, Color(strong(paint.red), strong(paint.green), strong(paint.blue)), if (p.dark) .65f else .42f)
    val inks = remember(p, body) {
        mapOf(
            Ink.LINE to p.ink, Ink.DIM to p.unknown, Ink.CARD to p.card, Ink.BODY to body, Ink.GLASS to p.glass, Ink.TYRE to if (p.dark) p.line else p.dim, Ink.OK to p.ok, Ink.GAS to p.ok.copy(alpha = .15f),
            Ink.WATCH to p.watch, Ink.BAD to p.bad, Ink.ACCENT to p.accent, Ink.LAMP to if (p.dark) Color(0xFF7A5B12) else Color(0xFFFFE9A8), Ink.BUBBLE to p.accent.copy(alpha = .12f),
        )
    }
    Column(modifier.widthIn(max = 480.dp).clearAndSetSemantics {}, horizontalAlignment = Alignment.CenterHorizontally) {
        Txt(words.t(), Type.head, p.dim, Modifier.heightIn(min = 26.dp), align = TextAlign.Center)
        Canvas(Modifier.fillMaxWidth().aspectRatio(WIDE / HIGH).clipToBounds()) {
            val (n, t) = at; val k = size.width / WIDE
            scale(k, k, Offset.Zero) { Artist(this, inks).draw(Moment(t).apply(SCENES[n].play)) }
        }
    }
}
