import type {
  IntegrationPlacesView,
  IntegrationSettingsPatch,
  IntegrationsView,
  IntegrationView,
} from "@shared/integrations";
import { IntegrationActions } from "./IntegrationActions";
import { drawEnabled, drawForgotten, drawGroupRule, drawRule } from "./integrationPresses";
import { rowAt, type SettingDraw } from "./settingSave";
import type { useSettingSave } from "./useSettingSave";

/** An open row's actions, each press saved through the tab's own writers and drawn at once. */
export function IntegrationRowActions({
  integration,
  places,
  grouped,
  save,
  savePlaces,
  configure,
}: {
  integration: IntegrationView;
  places: IntegrationPlacesView;
  /** The home sets a whole group of actions at once; an older one does not. */
  grouped: boolean;
  save: ReturnType<typeof useSettingSave<IntegrationsView>>["save"];
  savePlaces: ReturnType<typeof useSettingSave<IntegrationPlacesView>>["save"];
  configure: (
    id: string,
    patch: IntegrationSettingsPatch,
    draw: SettingDraw<IntegrationsView>,
    at: string,
  ) => Promise<unknown>;
}) {
  return (
    <IntegrationActions
      integration={integration}
      places={places}
      onForget={(action, scope) =>
        void savePlaces(
          () => window.mikocrew.integrations.forgetPlace(integration.id, action, scope),
          drawForgotten(integration.id, action, scope),
          rowAt(integration.id, `forget/${action}/${scope}`),
        )
      }
      onRule={(name, allowed) =>
        void save(
          () =>
            window.mikocrew.integrations.rule(
              integration.id,
              name,
              allowed,
              // An action's own consent token where it has one (Mollie), else the server's command revision.
              integration.actions.find((action) => action.name === name)?.tool ??
                integration.runsRevision,
            ),
          drawRule(integration.id, name, allowed),
          rowAt(integration.id, `rule/${name}`),
        )
      }
      onRules={
        grouped
          ? (choice) =>
              void save(
                () => window.mikocrew.integrations.rules(integration.id, choice),
                undefined,
                rowAt(integration.id, "rules"),
              )
          : undefined
      }
      onAction={(name, enabled) => {
        const tool = integration.actions.find((action) => action.name === name)?.tool;
        void configure(
          integration.id,
          {
            actions: { [name]: enabled },
            ...(tool ? { actionTools: { [name]: tool } } : {}),
          },
          drawEnabled(integration.id, name, enabled),
          rowAt(integration.id, `on/${name}`),
        );
      }}
      onGroupRule={(effect, allowed) =>
        void save(
          () =>
            window.mikocrew.integrations.groupRule(
              integration.id,
              effect,
              allowed,
              integration.runsRevision,
            ),
          drawGroupRule(integration.id, effect, allowed),
          rowAt(integration.id, `group/${effect}`),
        )
      }
    />
  );
}
