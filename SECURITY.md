# Reporting security concerns

For a suspected vulnerability, use **Report a vulnerability** on the
[repository’s Security page](https://github.com/chris-straka/ccez-llm/security)
when available. If the button is absent, [request a private contact](https://github.com/chris-straka/ccez-llm/issues/new?title=Request%20a%20private%20security%20contact)
with the title alone. Wait for a private channel before sharing details.

Include the platform, version or commit, affected feature, impact, and
a minimal reproduction with synthetic data. Keep API keys, conversations,
session cookies, local settings files and unredacted traces out of reports.
For an exposed provider key, revoke it with the provider and replace it in
Settings.

## Data boundaries

- Installed releases use the operating system’s credential store. Development
  builds may use a local file. Keep development credentials out of git.
- The web app stores encrypted credentials in local storage. IndexedDB
  holds the non-extractable key used to read them. If it cannot save a credential securely,
  the new value stays in memory. A script running in the app’s origin can
  still use the signed-in session.
- Chats and annotations are readable in the local profile. Provider requests
  can include selected text, conversation history and attachments. Use
  synthetic examples for testing and screenshots.

See [storage and network boundaries](docs/architecture.md#storage-and-network-boundaries)
and [data and API usage](docs/README.md#data-and-api-usage) for the code paths
and optional services involved.
