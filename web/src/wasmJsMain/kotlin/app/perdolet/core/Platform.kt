package app.perdolet.core

import app.perdolet.Bridge

/** The browser's side of core/src/jvm. */
open class IOException(message: String? = null) : Exception(message)

fun nowMs(): Long = Bridge.now().toLong()
fun resourceText(name: String): String = Bridge.text(name)
