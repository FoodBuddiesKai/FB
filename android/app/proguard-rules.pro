# kotlinx.serialization keeps generated serializers for @Serializable classes.
-keepattributes *Annotation*, InnerClasses
-keep,includedescriptorclasses class com.foodbudies.app.**$$serializer { *; }
-keepclassmembers class com.foodbudies.app.** { *** Companion; }
-keepclasseswithmembers class com.foodbudies.app.** { kotlinx.serialization.KSerializer serializer(...); }
