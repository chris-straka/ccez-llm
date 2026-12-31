buildscript {
    repositories {
        google()
        mavenCentral()
    }
    dependencies {
        classpath("com.android.tools.build:gradle:8.11.0")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.21")
    }
}

allprojects {
    repositories {
        for ((module, repo) in mapOf("words-client" to "ccez-lang-core", "words-offline" to "ccez-words-android")) {
            exclusiveContent {
                forRepository {
                    ivy {
                        url = uri("https://github.com/chris-straka/$repo/releases/download")
                        patternLayout { artifact("v[revision]/[artifact]-[revision].[ext]") }
                        metadataSources { artifact() }
                    }
                }
                filter { includeModule("uk.ccez", module) }
            }
        }
        google()
        mavenCentral()
    }
}

tasks.register("clean").configure {
    delete("build")
}

