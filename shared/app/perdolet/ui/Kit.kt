package app.perdolet.ui

import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.draw.rotate
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import app.perdolet.core.nowMs
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.perdolet.core.Level

val GroupShape = RoundedCornerShape(20.dp)
private val Side = 16.dp

@Composable
fun Txt(text: String, style: TextStyle = Type.body, color: Color = LocalPalette.current.ink, modifier: Modifier = Modifier, lines: Int = Int.MAX_VALUE, align: TextAlign? = null) =
    Text(text, modifier, color = color, style = style, maxLines = lines, overflow = TextOverflow.Ellipsis, textAlign = align)

/** A screen: large title that scrolls away, a bar with the way back, content in groups. */
@Composable
fun Page(
    title: String, onBack: (() -> Unit)? = null, backLabel: String? = null, action: (@Composable () -> Unit)? = null,
    bottomPadding: Dp = 32.dp, subtitle: String? = null, content: @Composable ColumnScope.() -> Unit,
) {
    val p = LocalPalette.current
    val scroll = rememberScrollState()
    // Read through a derived state, or every scrolled pixel would rebuild the whole screen.
    val scrolled by remember { derivedStateOf { scroll.value > 120 } }
    Column(Modifier.fillMaxSize().background(p.ground).padding(WindowInsets.statusBars.asPaddingValues())) {
        if (onBack != null || action != null) {
            Row(Modifier.align(Alignment.CenterHorizontally).widthIn(max = 640.dp).fillMaxWidth().height(48.dp).padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (onBack != null) BarButton(backLabel ?: S.back.t(), if (backLabel == null) Ic.back else null, onBack)
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    if (scrolled) Txt(title, Type.head, lines = 1)
                }
                action?.invoke()
            }
        }
        Column(
            Modifier.fillMaxSize().verticalScroll(scroll).padding(bottomBar().union(WindowInsets.ime).asPaddingValues()).padding(bottom = bottomPadding),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = 640.dp).fillMaxWidth()) {
                Txt(title, Type.large, modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = if (onBack == null && action == null) 20.dp else 4.dp).semantics { heading() })
                if (subtitle != null) Txt(subtitle, Type.sub, p.dim, Modifier.padding(horizontal = 20.dp).padding(top = 4.dp))
                Spacer(Modifier.height(14.dp))
                content()
            }
        }
    }
}

@Composable
fun BarButton(text: String, icon: ImageVector? = null, onClick: () -> Unit, enabled: Boolean = true, strong: Boolean = false) {
    val p = LocalPalette.current
    Row(
        Modifier.clip(RoundedCornerShape(12.dp)).clickable(enabled = enabled, role = Role.Button, onClick = onClick).heightIn(min = 44.dp).padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) { Icon(icon, null, Modifier.size(22.dp), tint = p.accent); Spacer(Modifier.width(2.dp)) }
        Txt(text, if (strong) Type.head else Type.body, if (enabled) p.accent else p.unknown, lines = 1)
    }
}

@Composable fun BarIcon(icon: ImageVector, label: String, onClick: () -> Unit) {
    val p = LocalPalette.current
    Box(Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onClick).semantics { contentDescription = label }, contentAlignment = Alignment.Center) { Icon(icon, null, Modifier.size(25.dp), tint = p.accent) }
}

/** A titled group of rows on one surface. */
@Composable
fun Group(title: String? = null, footer: String? = null, trailing: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val p = LocalPalette.current
    Column(Modifier.fillMaxWidth().padding(horizontal = Side).padding(bottom = 26.dp)) {
        if (title != null) Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 8.dp), verticalAlignment = Alignment.Bottom) {
            Txt(title, Type.title, modifier = Modifier.weight(1f).semantics { heading() })
            trailing?.invoke()
        }
        Column(Modifier.fillMaxWidth().clip(GroupShape).background(p.card), content = content)
        if (footer != null) Txt(footer, Type.note, p.dim, Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp))
    }
}

@Composable fun Line(start: Dp = 16.dp) = Box(Modifier.fillMaxWidth().padding(start = start).height(0.7.dp).background(LocalPalette.current.line))

/** Draws separators between rows so no screen has to count them. */
@Composable
fun <T> Rows(items: List<T>, lineStart: Dp = 16.dp, row: @Composable (T) -> Unit) = items.forEachIndexed { i, it ->
    if (i > 0) Line(lineStart)
    row(it)
}

/** A long history opens part by part, so the page stays light. */
@Composable
fun <T> LongRows(items: List<T>, lineStart: Dp = 16.dp, step: Int = 30, row: @Composable (T) -> Unit) {
    var shown by rememberSaveable { mutableIntStateOf(step) }
    Rows(items.take(shown), lineStart, row)
    if (items.size > shown) { Line(); Item(S.showMore.t(), titleColor = LocalPalette.current.accent, onClick = { shown += step * 2 }, chevron = false) }
}

/** Details most people never need: one row that opens what is under it. */
@Composable
fun Fold(title: String, content: @Composable () -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    Group { Item(title, onClick = { open = !open }, chevron = false, trailing = { Icon(Ic.chevron, null, Modifier.size(18.dp).rotate(if (open) -90f else 90f), tint = LocalPalette.current.unknown) }) }
    if (open) content()
}

/** Numbered lines get room between them and the number stands apart. */
@Composable
fun Steps(text: String, modifier: Modifier = Modifier.padding(16.dp)) = Column(modifier, verticalArrangement = Arrangement.spacedBy(12.dp)) {
    text.split("\n").filter { it.isNotBlank() }.forEach { line ->
        val n = Regex("^(\\d)\\. ").find(line)
        if (n == null) Txt(line) else Row { Txt(n.groupValues[1], Type.head, LocalPalette.current.accent, Modifier.width(24.dp)); Txt(line.drop(n.value.length), modifier = Modifier.weight(1f)) }
    }
}

@Composable
fun Item(
    title: String, modifier: Modifier = Modifier, subtitle: String? = null, value: String? = null, icon: ImageVector? = null, iconTint: Color? = null, level: Level? = null,
    titleColor: Color? = null, valueColor: Color? = null, onClick: (() -> Unit)? = null, chevron: Boolean = onClick != null, below: (@Composable () -> Unit)? = null, trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    val p = LocalPalette.current
    Row(
        modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier).heightIn(min = 52.dp).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (level != null) { LevelIcon(level); Spacer(Modifier.width(12.dp)) }
        if (icon != null) { Icon(icon, null, Modifier.size(26.dp), tint = iconTint ?: p.accent); Spacer(Modifier.width(14.dp)) }
        Column(Modifier.weight(1f)) {
            Txt(title, Type.body, titleColor ?: p.ink)
            if (subtitle != null) Txt(subtitle, Type.sub, p.dim, Modifier.padding(top = 1.dp))
            below?.invoke()
        }
        if (value != null) Txt(value, Type.body, valueColor ?: p.dim, Modifier.padding(start = 12.dp), align = TextAlign.End)
        trailing?.invoke(this)
        if (chevron) Icon(Ic.chevron, null, Modifier.padding(start = 6.dp).size(18.dp), tint = p.unknown)
    }
}

/** Status is always a shape as well as a colour. */
@Composable
fun LevelIcon(level: Level, size: Dp = 24.dp) {
    val p = LocalPalette.current
    val (icon, label) = when (level) {
        Level.OK -> Ic.check to S.levelOk; Level.WATCH -> Ic.warn to S.levelWatch; Level.BAD -> Ic.stop to S.levelBad; Level.INFO -> Ic.unknown to S.notChecked
    }
    val text = label.t()
    Icon(icon, null, Modifier.size(size).semantics { contentDescription = text }, tint = p.level(level))
}

fun levelText(l: Level) = when (l) { Level.OK -> S.levelOk; Level.WATCH -> S.levelWatch; Level.BAD -> S.levelBad; Level.INFO -> S.notChecked }

@Composable
fun MainButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, quiet: Boolean = false, danger: Boolean = false, onClick: () -> Unit) {
    val p = LocalPalette.current
    val bg = when { !enabled -> p.fill; quiet -> p.fill; danger -> p.bad; else -> p.accent }
    val fg = when { !enabled -> p.unknown; quiet && danger -> p.bad; quiet -> p.accent; danger -> if (p.dark) Color.Black else Color.White; else -> p.onAccent }
    Box(
        modifier.fillMaxWidth().heightIn(min = 54.dp).clip(RoundedCornerShape(16.dp)).background(bg).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp),
        contentAlignment = Alignment.Center,
    ) { Txt(text, Type.head, fg, align = TextAlign.Center) }
}

@Composable fun Actions(content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.fillMaxWidth().padding(horizontal = Side).padding(bottom = 26.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)

@Composable
fun <T> Segmented(options: List<Pair<T, String>>, selected: T, modifier: Modifier = Modifier, onSelect: (T) -> Unit) {
    val p = LocalPalette.current
    // Equal parts, unless a long word would get cut.
    val long = options.maxOf { it.second.length } > 8 // padding takes the room of about three letters
    Row(modifier.fillMaxWidth().clip(RoundedCornerShape(13.dp)).background(p.fill).padding(3.dp)) {
        options.forEach { (v, label) ->
            val on = v == selected
            val bg by animateColorAsState(if (on) (if (p.dark) Color(0xFF4A4F58) else Color.White) else Color.Transparent, label = "segment")
            Box(
                Modifier.weight(if (long) label.length + 3f else 1f).heightIn(min = 40.dp).clip(RoundedCornerShape(10.dp)).background(bg).selectable(on, role = Role.Tab) { onSelect(v) }.padding(horizontal = 4.dp, vertical = 9.dp),
                contentAlignment = Alignment.Center,
            ) { Txt(label, Type.sub.copy(fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium), lines = 1) }
        }
    }
}

@Composable
fun SwitchItem(title: String, on: Boolean, subtitle: String? = null, onChange: (Boolean) -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().toggleable(on, role = Role.Switch, onValueChange = onChange).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) { Txt(title); if (subtitle != null) Txt(subtitle, Type.sub, p.dim) }
        Switch(on, null, colors = SwitchDefaults.colors(checkedTrackColor = p.ok, checkedThumbColor = Color.White, uncheckedTrackColor = p.fill, uncheckedBorderColor = p.fill, uncheckedThumbColor = Color.White))
    }
}

@Composable
fun CheckItem(title: String, on: Boolean, subtitle: String? = null, below: (@Composable () -> Unit)? = null, onChange: (Boolean) -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.fillMaxWidth().toggleable(on, role = Role.Checkbox, onValueChange = onChange).heightIn(min = 52.dp).padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(24.dp).clip(CircleShape).then(if (on) Modifier.background(p.accent) else Modifier.border(1.7.dp, p.unknown, CircleShape)), contentAlignment = Alignment.Center) {
            if (on) Icon(Ic.check, null, Modifier.size(16.dp), tint = p.onAccent)
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) { Txt(title); if (subtitle != null) Txt(subtitle, Type.sub, p.dim); below?.invoke() }
    }
}

/** An empty field shows only its name; once it has text or the cursor, the name moves above. The height stays the same. */
@Composable
fun Field(
    label: String, value: String, onChange: (String) -> Unit, number: Boolean = false, hint: String? = null, error: String? = null, multiline: Boolean = false, capitals: Boolean = false, whole: Boolean = false,
) {
    val p = LocalPalette.current
    val touch = remember { MutableInteractionSource() }
    val focused by touch.collectIsFocusedAsState()
    val resting = value.isEmpty() && !focused && hint == null
    BasicTextField(
        value, onChange, Modifier.fillMaxWidth().semantics { contentDescription = label }, textStyle = Type.body.copy(color = p.ink),
        singleLine = !multiline, cursorBrush = SolidColor(p.accent), interactionSource = touch,
        keyboardOptions = KeyboardOptions(
            keyboardType = if (whole) KeyboardType.Number else if (number) KeyboardType.Decimal else KeyboardType.Text,
            capitalization = if (capitals) KeyboardCapitalization.Characters else if (number) KeyboardCapitalization.None else KeyboardCapitalization.Sentences, autoCorrectEnabled = !capitals,
        ),
        // The whole row takes the tap, not just the line of text.
        decorationBox = { inner ->
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                Box(Modifier.fillMaxWidth()) {
                    Column {
                        Spacer(Modifier.height(with(LocalDensity.current) { Type.note.lineHeight.toDp() } + 2.dp))
                        Box(Modifier.heightIn(min = 26.dp)) { if (value.isEmpty() && hint != null) Txt(hint, Type.body, p.unknown); inner() }
                    }
                    Txt(label, if (resting) Type.body else Type.note, if (error != null) p.bad else p.dim, Modifier.align(if (resting) Alignment.CenterStart else Alignment.TopStart), lines = if (resting) 2 else 1)
                }
                if (error != null) Txt(error, Type.note, p.bad, Modifier.padding(top = 2.dp))
            }
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateField(label: String, at: Long, onChange: (Long) -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    Item(label, value = units().date(at), valueColor = LocalPalette.current.accent, onClick = { open = true }, chevron = false)
    if (open) {
        val state = rememberDatePickerState(localDay(at) * DAY_MS)
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = { TextButton({
                state.selectedDateMillis?.let { ms ->
                    val day = ms.floorDiv(DAY_MS)
                    onChange(if (day == localDay(nowMs())) nowMs() else noon(day))
                }
                open = false
            }) { Text(S.done.t()) } },
            dismissButton = { TextButton({ open = false }) { Text(S.cancel.t()) } },
        ) { DatePicker(state) }
    }
}

@Composable
fun Confirm(title: String, text: String, action: String, danger: Boolean = true, onDismiss: () -> Unit, onConfirm: () -> Unit) = AlertDialog(
    onDismissRequest = onDismiss, title = { Text(title) }, text = { Text(text, style = Type.sub) },
    confirmButton = { TextButton({ onDismiss(); onConfirm() }) { Text(action, color = if (danger) LocalPalette.current.bad else LocalPalette.current.accent) } },
    dismissButton = { TextButton(onDismiss) { Text(S.cancel.t()) } },
)

@Composable
fun Progress(fraction: Float, color: Color, modifier: Modifier = Modifier) {
    val p = LocalPalette.current
    Box(modifier.fillMaxWidth().height(6.dp).clip(CircleShape).background(p.fill)) {
        Box(Modifier.fillMaxWidth(fraction.coerceIn(0.02f, 1f)).height(6.dp).clip(CircleShape).background(color))
    }
}

@Composable
fun Empty(text: String) = Txt(text, Type.body, LocalPalette.current.dim, Modifier.fillMaxWidth().padding(20.dp))

/** Figures side by side with their names underneath. */
@Composable
fun Figures(items: List<Pair<String, String>>) {
    val p = LocalPalette.current
    Column(Modifier.padding(vertical = 6.dp)) {
        items.chunked(2).forEach { pair ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 9.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                pair.forEach { (v, n) -> Column(Modifier.weight(1f)) { Txt(v, Type.figure.copy(fontSize = Type.title.fontSize, lineHeight = Type.title.lineHeight)); Txt(n, Type.note, p.dim, Modifier.padding(top = 2.dp)) } }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}
