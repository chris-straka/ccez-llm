// The TypeScript client consumes the same response frames and expectations
// in src/lib/providers/provider-contract.test.ts.
use super::*;
use serde_json::{json, Value};

fn reply(round: &Value) -> StubStep {
    let (content_type, body) = match &round["response"] {
        Value::Array(frames) => {
            let mut sse = String::new();
            for frame in frames {
                sse.push_str(&format!("data: {frame}\n\n"));
            }
            sse.push_str("data: [DONE]\n\n");
            ("text/event-stream", sse)
        }
        value => ("application/json", value.to_string()),
    };
    StubStep::Respond {
        status: round["status"].as_u64().unwrap_or(200).try_into().unwrap(),
        content_type,
        body: body.into_bytes(),
    }
}

fn record(events: &Arc<Mutex<Vec<String>>>) -> AttemptEvents {
    let tokens = Arc::clone(events);
    let retracts = Arc::clone(events);
    let fetches = Arc::clone(events);
    AttemptEvents {
        on_token: Box::new(move |word| tokens.lock().unwrap().push(format!("token {word}"))),
        on_round_retract: Box::new(move || retracts.lock().unwrap().push("retract".into())),
        on_fetch: Box::new(move |start, url| {
            fetches.lock().unwrap().push(if start {
                format!("fetch {url}")
            } else {
                "fetched".into()
            });
        }),
        on_retry_note: Box::new(|| panic!("Unexpected transport retry")),
        on_lookup: Box::new(|_| panic!("Unexpected server tool")),
        web: WebExtras::default(),
        stop: Arc::new(AtomicBool::new(false)),
    }
}

#[test]
fn shared_provider_contract() {
    let contract: Value =
        serde_json::from_str(include_str!("../../../../fixtures/provider-turns.json")).unwrap();
    let client = reqwest_client().unwrap();
    let page = contract["page"].clone();
    let fetch: PageFetch = Arc::new(move |url| {
        assert_eq!(page["url"], url);
        let text = page["result"]["content"].as_str().unwrap().to_owned();
        Box::pin(async move { Ok(text) })
    });
    for case in contract["cases"].as_array().unwrap() {
        let name = &case["name"];
        let rounds = case["rounds"].as_array().unwrap();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let port = run_stub(rounds.iter().map(reply).collect(), Arc::clone(&requests));
        let events = Arc::new(Mutex::new(Vec::new()));
        let result = tauri::async_runtime::block_on(drive_attempts(
            &client,
            &test_request(port),
            "",
            &fetch,
            &[],
            &mut || record(&events),
        ));
        let TurnOutcome::Done(content, usage, _) = result else {
            panic!("{name}: {result:?}");
        };
        assert_eq!(json!(*events.lock().unwrap()), case["events"], "{name}");
        assert_eq!(content, case["content"], "{name}");
        assert_eq!(json!(usage), case["usage"], "{name}");
        let requests = requests.lock().unwrap();
        assert_eq!(requests.len(), rounds.len(), "{name}");
        for (i, (body, round)) in requests.iter().zip(rounds).enumerate() {
            let req: Value = serde_json::from_str(body).unwrap();
            assert_eq!(req["stream"], round["stream"], "{name} round {i}");
            if round["tools"] == true {
                assert_eq!(req["tools"], json!([contract["tool"]]), "{name} round {i}");
            } else {
                assert!(req.get("tools").is_none(), "{name} round {i}");
            }
            let results: Vec<_> = req["messages"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|m| m["role"] == "tool")
                .collect();
            if round["toolResult"] == true {
                assert_eq!(results, [&contract["page"]["result"]], "{name} round {i}");
            } else {
                assert!(results.is_empty(), "{name} round {i}");
            }
        }
    }
}
