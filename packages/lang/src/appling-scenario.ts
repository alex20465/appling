import {
    isAction, isCallStep, isExternalOperation, isRole, isScenario, isUseCase,
    type Action, type Actor, type ErrorDecl, type ExternalOperation, type Query, type Role, type Scenario, type ScenarioStep, type UseCase
} from './generated/ast.js';

/** One `when ... then ...` of a scenario: its first, held by the scenario itself, or one of the steps after it. */
export type ScenarioCall = Scenario | ScenarioStep;

/** The `when ... then ...` steps of a scenario in order; none for a story the model does not cover yet. */
export function scenarioSteps(scenario: Scenario): ScenarioCall[] {
    return scenario.call ? [scenario, ...scenario.steps] : [];
}

/** What a scenario step's `when` runs. */
export function scenarioTarget(step: ScenarioCall): Action | UseCase | Query | ExternalOperation | undefined {
    return step.call?.target.ref;
}

/** The errors a scenario step's `when` may fail with: the action's own, or those of what a use case's steps call. */
export function scenarioErrors(step: ScenarioCall): ErrorDecl[] {
    const target = scenarioTarget(step);
    return target ? errorsOf(target, new Set()) : [];
}

function errorsOf(target: Action | UseCase | Query | ExternalOperation, seen: Set<UseCase>): ErrorDecl[] {
    if (isAction(target) || isExternalOperation(target)) return target.errors;
    if (!isUseCase(target) || seen.has(target)) return [];
    seen.add(target);
    return target.steps.filter(isCallStep).flatMap(step => {
        const called = step.call.target.ref;
        return [...(called ? errorsOf(called, seen) : []), ...step.handlers.flatMap(h => h.call.target.ref ? errorsOf(h.call.target.ref, seen) : [])];
    });
}

/** The actor or role a scenario step runs as: its own, else that of the step before it. */
export function scenarioPersona(step: ScenarioCall): Actor | Role | undefined {
    if (step.actor || isScenario(step)) return step.actor?.persona.ref;
    const steps = scenarioSteps(step.$container);
    return scenarioPersona(steps[steps.indexOf(step) - 1]);
}

/** The actor a scenario step runs as: the one in effect, or the first declared actor holding the role in effect. */
export function scenarioActor(step: ScenarioCall, actors: Actor[]): Actor | undefined {
    const persona = scenarioPersona(step);
    if (!isRole(persona)) return persona;
    return actors.find(a => a.roles.some(r => r.ref === persona));
}
