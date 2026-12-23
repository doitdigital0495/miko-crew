Adds the `bank` integration kind, the optional `bank` row view on `IntegrationView`, and the `miko:integrations:bank:prepare`, `miko:integrations:bank:app`, `miko:integrations:bank:aspsps`, `miko:integrations:bank:link-start`, `miko:integrations:bank:link-finish`, and `miko:integrations:bank:link-cancel` requests for linking read-only bank accounts through Enable Banking.

An older desktop view that does not list `bank-integration` receives `miko:integrations:list` and `miko:integrations` without `bank` rows or addable entries, so it keeps decoding its closed integration kind list cleanly.
