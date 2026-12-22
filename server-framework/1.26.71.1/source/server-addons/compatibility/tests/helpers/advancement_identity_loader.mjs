// The identity module subscribes to the native leave event at import time.
const serverStub = "data:text/javascript,export const world={afterEvents:{playerLeave:{subscribe(){}}}}";
export function resolve(specifier, context, nextResolve) {
  if (specifier === '@minecraft/server' && context.parentURL?.endsWith('/advancements/scripts/core/identity.js')) {
    return {url: serverStub, shortCircuit: true};
  }
  return nextResolve(specifier, context);
}
