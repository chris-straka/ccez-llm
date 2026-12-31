//! Shared dictionary hints. A hint never grants a save guard or word status.
use serde_json::Value;
use tauri::AppHandle;

#[tauri::command]
pub async fn words_dictionary(app: AppHandle, request: Value) -> Option<String> {
    #[cfg(target_os = "android")]
    return tauri::async_runtime::spawn_blocking(move || android::call(app, &request.to_string()))
        .await
        .ok()?;
    #[cfg(not(target_os = "android"))]
    let _ = app;
    #[cfg(target_os = "macos")]
    return tauri::async_runtime::spawn_blocking(move || {
        let home = std::path::PathBuf::from(std::env::var_os("HOME")?);
        local::query(&home, &request)
    })
    .await
    .ok()?;
    #[cfg(not(any(target_os = "macos", target_os = "android")))]
    {
        let _ = request;
        None
    }
}

#[cfg(any(target_os = "macos", all(unix, test)))]
mod local {
    use serde_json::Value;
    use std::io::Write;
    use std::os::unix::fs::PermissionsExt;
    use std::path::Path;
    use std::process::{Command, Stdio};

    fn valid(lang: &str) -> bool {
        (2..=3).contains(&lang.len()) && lang.bytes().all(|b| b.is_ascii_lowercase())
    }

    fn present(home: &Path, lang: &str) -> bool {
        [
            ".ccez-words/packs",
            "Library/Application Support/ccez-keys/dict",
        ]
        .iter()
        .any(|dir| home.join(dir).join(format!("{lang}.pack")).is_file())
    }

    pub fn query(home: &Path, request: &Value) -> Option<String> {
        let helper = home.join(".local/bin/words-hint");
        let meta = helper.metadata().ok()?;
        if !meta.is_file() || meta.permissions().mode() & 0o111 == 0 {
            return None;
        }
        match request["action"].as_str()? {
            "available" => return Some("mac".into()),
            "installed" => {
                let langs: Vec<_> = request["languages"]
                    .as_array()?
                    .iter()
                    .take(64)
                    .filter_map(Value::as_str)
                    .filter(|lang| valid(lang) && present(home, lang))
                    .collect();
                return Some(langs.join(","));
            }
            // Explicit Settings action only. The helper verifies the digest
            // and reuses an existing Keys pack before installing anything.
            "install" => {
                let lang = request["lang"].as_str()?;
                if !valid(lang) {
                    return None;
                }
                let status = Command::new(helper)
                    .args(["--install", lang])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .status()
                    .ok()?;
                return (status.success() && present(home, lang)).then(|| lang.to_owned());
            }
            "hint" => {}
            _ => return None,
        }
        let selection = &request["selection"];
        let lang = selection["lang"].as_str()?;
        let term = selection["term"].as_str()?;
        if !valid(lang)
            || term.trim().is_empty()
            || term.chars().count() > 100
            || term.chars().any(char::is_control)
        {
            return None;
        }
        // No shell, command-line text, sentence, automatic install or remote lookup.
        let mut child = Command::new(helper)
            .args(["--lang", lang])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let written = child.stdin.take()?.write_all(term.as_bytes());
        let out = child.wait_with_output().ok()?;
        if written.is_err() || !out.status.success() || out.stdout.len() > 8192 {
            return None;
        }
        let value = serde_json::from_slice::<Value>(&out.stdout).ok()?;
        let gloss = value["gloss"].as_str()?.trim();
        (!gloss.is_empty() && gloss.len() <= 2048 && !gloss.chars().any(char::is_control))
            .then(|| gloss.to_owned())
    }
}

#[cfg(target_os = "android")]
mod android {
    use jni::{
        objects::{GlobalRef, JClass, JString, JValue},
        JNIEnv, JavaVM,
    };
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter};

    static BRIDGE: OnceLock<(JavaVM, GlobalRef)> = OnceLock::new();
    static APP: OnceLock<AppHandle> = OnceLock::new();

    #[no_mangle]
    pub extern "C" fn Java_studio_ccez_app_WordsBridge_nativeInit(env: JNIEnv, class: JClass) {
        if let (Ok(vm), Ok(class)) = (env.get_java_vm(), env.new_global_ref(class)) {
            let _ = BRIDGE.set((vm, class));
        }
    }

    #[no_mangle]
    pub extern "C" fn Java_studio_ccez_app_WordsBridge_nativeChanged(_: JNIEnv, _: JClass) {
        if let Some(app) = APP.get() {
            let _ = app.emit("words-reading", ());
        }
    }

    pub fn call(app: AppHandle, request: &str) -> Option<String> {
        let _ = APP.set(app);
        let (vm, class) = BRIDGE.get()?;
        let mut env = vm.attach_current_thread().ok()?;
        let input = env.new_string(request).ok()?;
        let out = env
            .call_static_method(
                class,
                "call",
                "(Ljava/lang/String;)Ljava/lang/String;",
                &[JValue::from(&input)],
            )
            .ok()?
            .l()
            .ok()?;
        if out.is_null() {
            return None;
        }
        let value = JString::from(out);
        let string = env.get_string(&value).ok()?.to_string_lossy().into_owned();
        Some(string)
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::local::query;
    use serde_json::json;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn mac_helper_gets_only_language_and_selected_text() {
        use std::fs;
        let path = std::env::temp_dir().join(format!("ccez-words-test-{}", std::process::id()));
        fs::create_dir(&path).unwrap();
        let helper = path.join(".local/bin/words-hint");
        fs::create_dir_all(helper.parent().unwrap()).unwrap();
        let tap = json!({"action":"hint","selection":{"lang":"fr","term":"béton","sentence":"Le béton gris."}});
        assert_eq!(query(&path, &tap), None);
        fs::write(
            &helper,
            r#"#!/bin/sh
if test "$1" = --install; then
  test "$#" = 2 && test "$2" = da || exit 1
  touch "$(dirname "$0")/../../.ccez-words/packs/da.pack"
  exit $?
fi
test "$#" = 2 && test "$1" = --lang && test "$2" = fr && test "$(cat)" = béton || exit 1
echo '{"gloss":"concrete","source":"dictionary"}'
"#,
        )
        .unwrap();
        fs::set_permissions(&helper, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(
            query(&path, &json!({"action":"available"})).as_deref(),
            Some("mac")
        );
        assert_eq!(query(&path, &tap).as_deref(), Some("concrete"));
        fs::create_dir_all(path.join(".ccez-words/packs")).unwrap();
        let keys = path.join("Library/Application Support/ccez-keys/dict");
        fs::create_dir_all(&keys).unwrap();
        fs::write(keys.join("fr.pack"), b"existing pack").unwrap();
        let list = json!({"action":"installed","languages":["fr","da","../fr","fr/.."]});
        assert_eq!(query(&path, &list).as_deref(), Some("fr"));
        assert_eq!(
            query(&path, &json!({"action":"install","lang":"da"})).as_deref(),
            Some("da")
        );
        assert_eq!(query(&path, &list).as_deref(), Some("fr,da"));
        let mut bad = tap.clone();
        bad["selection"]["lang"] = json!("--install");
        assert_eq!(query(&path, &bad), None);
        assert_eq!(
            query(
                &path,
                &json!({"action":"resolve","selection":tap["selection"]})
            ),
            None
        );
        fs::remove_dir_all(path).unwrap();
    }
}
