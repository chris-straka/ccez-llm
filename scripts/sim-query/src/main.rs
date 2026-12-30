//! Read simctl and idb JSON without booting or connecting to a simulator.
use anyhow::{Context, Result, bail};
use regex::RegexBuilder;
use serde_json::{Deserializer, Value};
use std::{env, io};

fn select(json: &Value, kind: &str) -> Result<String> {
    let list = json[kind].as_array().context("Missing simctl list")?;
    let item = list
        .iter()
        .rev()
        .find(|item| {
            if kind == "runtimes" {
                item["platform"] == "iOS" && item["isAvailable"] == true
            } else {
                item["name"].as_str().is_some_and(|s| {
                    s.starts_with("iPhone") && s.contains("Pro") && !s.contains("Max")
                })
            }
        })
        .context("No matching iPhone simulator")?;
    Ok(item["identifier"]
        .as_str()
        .context("Missing identifier")?
        .into())
}
fn query(raw: &str, args: &[String]) -> Result<Option<String>> {
    let mode = args[0].as_str();
    match mode {
        "runtimes" | "devicetypes" => return select(&serde_json::from_str(raw)?, mode).map(Some),
        "all" | "point" => {}
        _ => bail!("Expected runtimes, devicetypes, all or point"),
    }
    let pattern = RegexBuilder::new(args.get(1).context("Missing pattern")?)
        .case_insensitive(true)
        .build()?;
    let kind = args.get(2).map(|s| s.to_lowercase()).unwrap_or_default();
    // Different idb versions return an array, a single hit, or newline-delimited objects.
    let values = Deserializer::from_str(raw).into_iter::<Value>();
    for value in values {
        let value = value?;
        let elements = value
            .as_array()
            .map_or(std::slice::from_ref(&value), |v| v.as_slice());
        for e in elements
            .iter()
            .take(if mode == "point" { 1 } else { usize::MAX })
        {
            if !e["type"]
                .as_str()
                .unwrap_or("")
                .to_lowercase()
                .contains(&kind)
            {
                continue;
            }
            if ["AXLabel", "AXValue", "title"].iter().any(|k| {
                let s = &e[*k];
                let text = match s {
                    Value::Null => return false,
                    Value::String(v) => v.to_owned(),
                    other => other.to_string(),
                };
                let text = text.trim();
                !text.is_empty() && pattern.is_match(text)
            }) {
                let number = |key: &str| e["frame"][key].as_f64().context("Missing frame");
                let x = (number("x")? + number("width")? / 2.) as i64;
                let y = (number("y")? + number("height")? / 2.) as i64;
                return Ok(Some(format!("{x} {y}")));
            }
        }
        if mode == "point" {
            break;
        }
    }
    Ok(None)
}
fn main() -> Result<()> {
    let args: Vec<_> = env::args().skip(1).collect();
    if args.is_empty() || matches!(args[0].as_str(), "-h" | "--help") {
        println!("sim-query devicetypes | runtimes | all PATTERN [TYPE] | point PATTERN");
        return Ok(());
    }
    match query(&io::read_to_string(io::stdin())?, &args)? {
        Some(result) => println!("{result}"),
        None => std::process::exit(1),
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn simctl_selection() {
        let input = json!({"devicetypes":[{"name":"iPhone Pro","identifier":"old"},{"name":"iPhone 18 Pro","identifier":"good"},{"name":"iPhone 18 Pro Max","identifier":"wrong"}],"runtimes":[{"platform":"iOS","isAvailable":true,"identifier":"ok"},{"platform":"iOS","isAvailable":false,"identifier":"bad"}]});
        assert_eq!(select(&input, "devicetypes").unwrap(), "good");
        assert_eq!(select(&input, "runtimes").unwrap(), "ok");
    }
    #[test]
    fn idb_formats_and_types() {
        let hit = json!({"AXLabel":" Send ","type":"AXButton","frame":{"x":1,"y":1.5,"width":5,"height":7}});
        for input in [
            json!([{}, hit]).to_string(),
            format!("{{}}\n{hit}"),
            hit.to_string(),
        ] {
            assert_eq!(
                query(&input, &["all".into(), "^send$".into(), "button".into()])
                    .unwrap()
                    .as_deref(),
                Some("3 5")
            );
            assert!(
                query(&input, &["all".into(), "send".into(), "field".into()])
                    .unwrap()
                    .is_none()
            );
        }
        assert!(
            query(
                &json!([{}, hit]).to_string(),
                &["point".into(), "Send".into()]
            )
            .unwrap()
            .is_none()
        );
        assert!(query("bad", &["point".into(), "test".into()]).is_err());
    }
}
