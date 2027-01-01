@file:OptIn(ExperimentalWasmJsInterop::class)
package app.perdolet

import kotlinx.coroutines.await
import kotlin.js.Promise

/** bridge.js: the few browser features the app needs, kept behind plain strings and numbers. */
@JsName("bridge")
external object Bridge {
    val ready: Promise<JsAny?>
    fun now(): Double
    fun text(name: String): String
    fun binary(name: String): Promise<JsString>
    fun language(): String
    fun device(): String
    fun get(key: String): String?
    fun set(key: String, value: String?)

    fun rows(): Promise<JsString>
    fun putRows(json: String): Promise<JsAny?>
    fun removeRows(ids: String): Promise<JsAny?>

    fun http(method: String, url: String, headers: String, text: String?, base64: String?): Promise<JsString>

    fun pickPhoto(camera: Boolean): Promise<JsString>
    fun photo(id: String): Promise<JsString>
    fun keepPhoto(id: String, base64: String): Promise<JsAny?>
    fun pendingPhotos(): Promise<JsString>
    fun photoSent(id: String): Promise<JsAny?>

    fun zoneOffset(at: Double): Double
    fun number(tag: String, v: Double, digits: Int): String
    fun date(tag: String, at: Double): String
    fun day(tag: String, at: Double): String
    fun canShare(): Boolean
    fun shareText(text: String)
    fun time(tag: String, at: Double): String
    fun month(tag: String, at: Double): String

    fun backWanted(on: Boolean)
    fun onBack(f: () -> Unit)
    fun onInset(f: (Double) -> Unit)
    fun onVisible(f: () -> Unit)
    fun calm(): Boolean
    fun awake(on: Boolean)
    fun search(words: String)
    fun copy(text: String)
    fun share(name: String, text: String)
    fun version(): Promise<JsString>
    fun update(): Promise<JsAny?>
    fun started()
    fun look(dark: Boolean, lang: String)
}

/** A failed promise becomes an ordinary exception with the browser's own words. */
suspend fun Promise<JsString>.text(): String = await<JsString>().toString()
suspend fun Promise<JsAny?>.done() { await<JsAny?>() }
