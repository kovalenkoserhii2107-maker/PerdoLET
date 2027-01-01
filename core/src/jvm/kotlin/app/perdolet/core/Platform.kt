package app.perdolet.core

/** What the shared code needs from the JVM. web/ has the same few names for the browser. */
typealias IOException = java.io.IOException

fun nowMs(): Long = System.currentTimeMillis()
fun resourceText(name: String): String = Profile::class.java.getResource("/$name")!!.readText()
