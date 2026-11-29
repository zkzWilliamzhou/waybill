# Waybill Glossary
- **Message** — A named, versioned payload shape defined by an encode/decode pair.
- **Protocol** — The collection of Messages, a current version and a capability set shared by two realms.
- **Envelope** — The sealed, JSON-safe carrier of a Message: type, version, payload and id.
- **Migration Chain** — The ordered version steps that lift an older Envelope's payload to the current version.
- **Handshake** — The exchange that agrees on a version and the capabilities common to both sides.
- **Port** — Any structured-clone transport that carries Envelopes.
