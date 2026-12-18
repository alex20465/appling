---
"@appling/viz": minor
"appling-vscode": minor
---

The use case diagram matches what actors do: an actor is joined to the actions its pages offer it, a flow joins its use case to the actions of its pages, actors that reach nothing are left out, and the include lines run on trunks with labels that no longer overlap. The actors stand as a list, and the diagram draws only what the actor you click reaches (reachedBy, the actor and onActor props of UseCaseCanvas). The diagram zooms with the wheel and the zoom buttons and opens fitted into view. useCaseDiagram returns offers, layoutUseCases the offers and a label per line.
