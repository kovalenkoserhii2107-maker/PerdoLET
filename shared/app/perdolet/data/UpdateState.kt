package app.perdolet.data

sealed interface UpdateState {
    data object Unknown : UpdateState
    data object Checking : UpdateState
    data object Latest : UpdateState
    data object Offline : UpdateState
    data class Available(val release: Release) : UpdateState
    data class Downloading(val release: Release, val fraction: Float) : UpdateState
    /** The system shows its own confirmation now. */
    data class Installing(val release: Release) : UpdateState
    data class Failed(val release: Release) : UpdateState
}
