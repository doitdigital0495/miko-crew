Adds the `clickup` integration kind, the optional `clickup` row view on `IntegrationView`, and the `miko:integrations:clickup:connect` request, which keeps a pasted ClickUp personal API token in Secrets and adds a row for each workspace it reaches.

An older desktop view that does not list `clickup-integration` receives `miko:integrations:list` and `miko:integrations` without `clickup` rows or addable entries, so it keeps decoding its closed integration kind list cleanly.
