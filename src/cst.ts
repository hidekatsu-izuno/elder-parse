import {
	_compileUnsafe,
	compile,
	is,
	type Options,
	prepareContext,
} from "css-select";
import { escapeXml } from "./utils.ts";

export type CstAttrs = {
	[name: string]: string | number | boolean | undefined;
};

export type CstPrintOptions = {
	token?: boolean;
	trivia?: boolean;
	empty?: boolean;
};

const KEY_PARENT = Symbol.for("parent");
const DIRECT_CHILD_TYPE =
	/^[\t\n\f\r ]*(?::scope[\t\n\f\r ]*)?>[\t\n\f\r ]*\[type[\t\n\f\r ]*=[\t\n\f\r ]*([a-zA-Z][a-zA-Z0-9_-]*)[\t\n\f\r ]*\][\t\n\f\r ]*$/;

class CstNodeAdapter implements NonNullable<
	Options<CstNode, CstNode>["adapter"]
> {
	static OPTIONS = {
		xmlMode: true,
		adapter: new CstNodeAdapter(),
	} satisfies Options<CstNode, CstNode>;

	// css-select uses a shared predicate for selectors it knows cannot match.
	static #neverMatches = _compileUnsafe(":not(*)", CstNodeAdapter.OPTIONS);

	static find(
		root: CstNode,
		selector: string,
		matches?: CstNode[],
	): CstNode | undefined {
		const directChild = DIRECT_CHILD_TYPE.exec(selector);
		if (directChild) {
			return this.#findDirectChildren(root, directChild[1], matches);
		}

		const context = [root];
		const test = _compileUnsafe(selector, this.OPTIONS, context);
		if (test === this.#neverMatches) {
			return;
		}
		const roots = test.shouldTestNextSiblings
			? prepareContext(context, this.OPTIONS.adapter, true)
			: context;

		// Resume each parent at its next child after visiting the current branch.
		const parents: CstNode[] = [];
		const nextIndexes: number[] = [];
		for (const start of roots) {
			let node = start;
			let index = 2;
			if (test(node)) {
				if (!matches) {
					return node;
				}
				matches.push(node);
			}
			for (;;) {
				if (index >= node.length) {
					const parent = parents.pop();
					if (!parent) {
						break;
					}
					node = parent;
					index = nextIndexes.pop()!;
					continue;
				}

				const child = node[index++];
				if (!(child instanceof CstNode)) {
					continue;
				}
				if (test(child)) {
					if (!matches) {
						return child;
					}
					matches.push(child);
				}
				if (child.length > 2) {
					parents.push(node);
					nextIndexes.push(index);
					node = child;
					index = 2;
				}
			}
		}
	}

	static #findDirectChildren(root: CstNode, type: string, matches?: CstNode[]) {
		const { adapter } = this.OPTIONS;
		for (let i = 2; i < root.length; i++) {
			const child = root[i];
			if (
				child instanceof CstNode &&
				child.parent === root &&
				adapter.getAttributeValue(child, "type") === type
			) {
				if (!matches) {
					return child;
				}
				matches.push(child);
			}
		}
	}

	isTag(node: CstNode): node is CstNode {
		return node instanceof CstNode;
	}

	hasAttrib(elem: CstNode, name: string): boolean {
		return name in elem[1];
	}

	getAttributeValue(elem: CstNode, name: string) {
		return (elem[1] as any)?.[name]?.toString();
	}

	getChildren(node: CstNode): CstNode[] {
		const result: CstNode[] = [];
		for (let i = 2; i < node.length; i++) {
			const child = node[i];
			if (child instanceof CstNode) {
				result.push(child);
			}
		}
		return result;
	}

	getName(node: CstNode): string {
		return node.name;
	}

	getParent(node: CstNode): CstNode | null {
		return node.parent ?? null;
	}

	getSiblings(node: CstNode): CstNode[] {
		const result: CstNode[] = [];
		const parent = node.parent;
		if (parent) {
			for (let i = 2; i < parent.length; i++) {
				const child = parent[i];
				if (child instanceof CstNode) {
					result.push(child);
				}
			}
		}
		return result;
	}

	getText(node: CstNode): string {
		let str = "";
		for (let i = 2; i < node.length; i++) {
			const child = node[i];
			if (child instanceof CstNode) {
				str += this.getText(child);
			}
		}
		return str;
	}

	removeSubsets(nodes: CstNode[]): CstNode[] {
		return Array.from(new Set(nodes));
	}
}

export class CstNode extends Array<CstAttrs | CstNode | string> {
	static parseJSON(source: any): CstNode {
		const text = typeof source === "string" ? source : JSON.stringify(source);
		const node = JSON.parse(text, (key, value) => {
			if (value?.constructor === Object) {
				return Object.keys(value).reduce((obj: any, key: string) => {
					if (key === "__proto__") {
						throw new Error("Illegal property: __proto__");
					}

					const type = key === "type" ? "string" : typeof value[key];
					if (type === "string") {
						obj[key] = value[key] ?? "";
					} else if (type === "number" || type === "boolean") {
						obj[key] = value[key];
					} else {
						obj[key] = undefined;
					}
					return obj;
				}, {});
			}
			return value;
		});

		function traverse(current: Array<unknown>) {
			if (
				current[0] === "node" ||
				current[0] === "token" ||
				current[0] === "trivia"
			) {
				if (current.length < 2) {
					throw new SyntaxError();
				}
			} else if (current[0] === "meta") {
				if (current.length !== 2) {
					throw new SyntaxError();
				}
			} else {
				throw new SyntaxError();
			}

			if (current[1]?.constructor !== Object) {
				throw new SyntaxError();
			}

			const attrs = current[1] as Record<string, any>;
			if (
				current[0] === "node" ||
				current[0] === "token" ||
				current[0] === "trivia"
			) {
				if (typeof attrs?.type !== "string") {
					throw new SyntaxError();
				}
			}
			for (const value of Object.values(attrs)) {
				if (
					typeof value !== "string" &&
					typeof value !== "number" &&
					typeof value !== "boolean"
				) {
					throw new SyntaxError(
						`'${value}' must be string, number or boolean.`,
					);
				}
			}

			Object.setPrototypeOf(current, CstNode.prototype);
			for (let i = 2; i < current.length; i++) {
				const child = current[i];
				if (Array.isArray(child) && typeof child[0] === "string") {
					traverse(child);
					child[1][KEY_PARENT] = current;
				} else if (typeof child !== "string") {
					throw new SyntaxError();
				}
			}
		}

		if (Array.isArray(node)) {
			traverse(node);
		} else {
			throw new SyntaxError();
		}
		return node as CstNode;
	}

	0: string;
	1: CstAttrs & {
		[KEY_PARENT]?: CstNode;
	};

	constructor(
		name: string,
		attrs: CstAttrs,
		...childNodes: (CstNode | string)[]
	) {
		super(2 + childNodes.length);
		this[0] = name;
		this[1] = attrs;
		for (let i = 0; i < childNodes.length; i++) {
			this[i + 2] = childNodes[i];
			if (this[i + 2] instanceof CstNode) {
				const attrs = this[i + 2][1] as { [KEY_PARENT]?: CstNode };
				attrs[KEY_PARENT] = this;
			}
		}
	}

	get name() {
		return this[0];
	}

	get attrs(): Readonly<Record<string, string | number | boolean | undefined>> {
		return this[1];
	}

	get parent(): CstNode | undefined {
		return this[1][KEY_PARENT];
	}

	get children() {
		return this.slice(2);
	}

	append(node: CstNode | string) {
		if (node instanceof CstNode) {
			const parent = node[1][KEY_PARENT];
			if (parent) {
				const index = parent.indexOf(node);
				if (index !== -1) {
					parent.splice(index, 1);
				}
			}
			this.push(node);
			node[1][KEY_PARENT] = this;
		} else {
			this.push(node);
		}
	}

	remove(node: CstNode | string) {
		for (let i = this.length - 1; i > 1; i--) {
			if (this[i] === node) {
				this.splice(i, 1);
				if (node instanceof CstNode) {
					delete node[1][KEY_PARENT];
				}
			}
		}
		return node;
	}

	is(selector: string) {
		return is(this, selector, CstNodeAdapter.OPTIONS);
	}

	selectParent(selector: string): CstNode | undefined {
		let test: ((node: CstNode) => boolean) | undefined;
		for (let current = this.parent; current; current = current.parent) {
			let matches: boolean;
			if (current.is === CstNode.prototype.is) {
				test ??= compile(selector, CstNodeAdapter.OPTIONS);
				matches = test(current);
			} else {
				matches = current.is(selector);
			}
			if (matches) {
				return current;
			}
		}
	}

	selectOne(selector: string): CstNode | undefined {
		return CstNodeAdapter.find(this, selector);
	}

	selectAll(selector: string): CstNode[] {
		const matches: CstNode[] = [];
		CstNodeAdapter.find(this, selector, matches);
		return matches;
	}

	text() {
		let out = "";
		function print(elem: CstNode | string) {
			if (elem instanceof CstNode) {
				if (elem[0] === "trivia") {
					// no handle
				} else {
					for (let i = 2; i < elem.length; i++) {
						print(elem[i] as CstNode | string);
					}
				}
			} else if (typeof elem === "string") {
				out += elem;
			}
		}
		print(this);
		return out;
	}

	textAll() {
		const array: string[] = [];
		function collect(elem: CstNode | string) {
			if (elem instanceof CstNode) {
				if (elem[0] === "trivia") {
					// no handle
				} else {
					for (let i = 2; i < elem.length; i++) {
						collect(elem[i] as CstNode | string);
					}
				}
			} else if (typeof elem === "string") {
				array.push(elem);
			}
		}
		collect(this);
		return array;
	}

	clone() {
		return CstNode.parseJSON(this.toJSONString());
	}

	toJSONString() {
		let out = "";
		function print(elem: CstNode, indent: number) {
			for (let i = 0; i < indent; i++) {
				out += "\t";
			}
			out += `[${JSON.stringify(elem[0])}, {`;
			let first = true;
			for (const key of Object.keys(elem[1]).sort((a, b) => {
				if (a === "type") {
					return b !== "type" ? -1 : 0;
				} else if (b === "type") {
					return 1;
				} else {
					return a > b ? 1 : a < b ? -1 : 0;
				}
			})) {
				const value = elem[1][key];
				if (value === undefined) {
					continue;
				}
				if (first) {
					out += " ";
					first = false;
				} else {
					out += ", ";
				}
				out += `${JSON.stringify(key)}: ${JSON.stringify(value)}`;
			}
			if (!first) {
				out += " ";
			}
			out += "}";
			if (elem.length > 2) {
				for (let i = 2; i < elem.length; i++) {
					const child = elem[i];
					if (child instanceof CstNode) {
						out += ",\n";
						print(child, indent + 1);
					} else {
						out += ",";
						if (elem[0] === "node") {
							out += "\n";
							for (let i = 0; i < indent + 1; i++) {
								out += "\t";
							}
						} else {
							out += " ";
						}
						out += JSON.stringify(child);
					}
				}
				if (elem[0] === "node") {
					out += "\n";
					for (let i = 0; i < indent; i++) {
						out += "\t";
					}
				}
			}
			out += "]";
		}
		print(this, 0);
		return out;
	}

	toXMLString() {
		let out = "";
		function print(elem: CstNode, indent: number) {
			for (let i = 0; i < indent; i++) {
				out += "\t";
			}
			out += `<${escapeXml(elem[0])}`;
			for (const key of Object.keys(elem[1]).sort((a, b) => {
				if (a === "type") {
					return b !== "type" ? -1 : 0;
				} else if (b === "type") {
					return 1;
				} else {
					return a > b ? 1 : a < b ? -1 : 0;
				}
			})) {
				const value = elem[1][key];
				out += ` ${escapeXml(key)}="${escapeXml(value != null ? value.toString() : "")}"`;
			}
			if (elem.length > 2) {
				out += ">";
				for (let i = 2; i < elem.length; i++) {
					const child = elem[i];
					if (child instanceof CstNode) {
						out += "\n";
						print(child, indent + 1);
					} else {
						if (elem[0] === "node") {
							out += "\n";
							for (let i = 0; i < indent + 1; i++) {
								out += "\t";
							}
						}
						out += escapeXml(child.toString());
					}
				}
				if (elem[0] === "node") {
					out += "\n";
					for (let i = 0; i < indent; i++) {
						out += "\t";
					}
				}
				out += `</${escapeXml(elem[0])}>`;
			} else {
				out += ` />`;
			}
		}
		print(this, 0);
		return out;
	}

	toPlainString() {
		let out = "";
		function print(elem: CstNode, indent: number) {
			for (let i = 2; i < elem.length; i++) {
				const child = elem[i];
				if (child instanceof CstNode) {
					print(child, indent + 1);
				} else {
					out += child.toString();
				}
			}
		}
		print(this, 0);
		return out;
	}

	toString() {
		return this.toJSONString();
	}
}
