# kotlinx.serialization and Room ship their own rules.
# The source is open, so hiding names gains nothing and would make crash reports unreadable.
-dontobfuscate
# Unused code is removed, the rest stays as compiled: fewer surprises between tests and the phone.
-dontoptimize
-dontwarn org.slf4j.**
