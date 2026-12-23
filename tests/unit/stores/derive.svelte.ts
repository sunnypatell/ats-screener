// reads a store the way a component does. import it after vi.resetModules, next to the store
export function derive<T>(read: () => T): () => T {
	const value = $derived(read());
	return () => value;
}
