import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { CstNode } from "../src/cst.ts";
import { Token, TokenType } from "../src/lexer.ts";
import { CstBuilder } from "../src/parser.ts";

suite("test cst", () => {
	test("test parse", () => {
		const actual = CstNode.parseJSON(`
			["node", { "type": "a" },
				["node", { "type": "b", "attr": "b2" },
					["node", { "type": "text", "value": "text" },
						["token", { "type": "token" }, "test"]
					],
					["node", { "type": "100", "value": 100 }],
					["node", { "type": "true", "value": true }],
					["node", { "type": "undefined" }]
				],
				["meta", { "extra": "c" }]
			]
		`);
		const builder = new CstBuilder();
		builder.start("a");
		{
			builder.start("b", { attr: "b2" });
			{
				builder.start("text", { value: "text" });
				builder.token(new Token(new TokenType("token"), "test"));
				builder.end();

				builder.start("100", { value: 100 });
				builder.end();

				builder.start("true", { value: true });
				builder.end();

				builder.start("undefined", { value: undefined });
				builder.end();
			}
			builder.end();
			builder.meta({ extra: "c" });
		}
		const expected = builder.end();
		assert.deepEqual(actual.toXMLString(), expected.toXMLString());

		try {
			CstNode.parseJSON(["node", { type: "a", __proto__: "" }]);
			assert.fail();
		} catch (err: unknown) {
			assert.ok(err);
		}
	});

	test("test is", () => {
		const cst = CstNode.parseJSON([
			"node",
			{ type: "a" },
			[
				"node",
				{ type: "b", value: "b2" },
				["node", { type: "b", value: "b3" }],
				["node", { type: "ba", value: "ba1" }],
				["node", { type: "ba", value: "ba2" }],
				["node", { type: "ba", value: "ba3" }],
			],
			["node", { type: "c" }],
		]);
		assert.equal(cst.is("[type=a]"), true);
		assert.equal(cst.is(":has(> [type=b])"), true);
		assert.equal(cst.is(":has(> [type=c])"), true);
		assert.equal(cst.is(":has(> [type=ba])"), false);
		assert.equal(!!cst.selectOne("> [type=b] > [type=ba]"), true);
		assert.equal(cst.is(":has(> [type=b] > [type=ba])"), true);
	});

	test("match :has( inside a quoted attribute value", () => {
		const child = new CstNode("token", { type: "identifier" });
		const root = new CstNode("node", { type: "root", value: ":has(" }, child);
		const selector = '[value=":has("]';

		assert.equal(root.is(selector), true);
		assert.equal(root.selectOne(selector), root);
		assert.deepEqual(root.selectAll(selector), [root]);
		assert.equal(child.selectParent(selector), root);
	});

	test("test selectOne/selectParent/selectAll", () => {
		const cst = CstNode.parseJSON([
			"node",
			{ type: "a" },
			["node", { type: "a", value: "a1" }],
			["node", { type: "b", value: "b1" }],
			[
				"node",
				{ type: "b", value: "b2" },
				["node", { type: "b", value: "b3" }],
				["node", { type: "ba", value: "ba1" }],
				["node", { type: "ba", value: "ba2" }],
				["node", { type: "ba", value: "ba3" }],
			],
			["node", { type: "c", value: "c1" }],
			["node", { type: "c", value: "c2" }],
			["node", { type: "c", value: "c3" }],
		]);

		assert.equal(cst.selectOne("> [type=b]"), cst.children[1]);

		assert.equal(cst.selectOne("> node[type=b]"), cst.children[1]);
		assert.equal(cst.selectOne("> *[type=b]"), cst.children[1]);
		assert.equal(cst.selectOne("> [type=b][value=b2]"), cst.children[2]);
		assert.equal(
			cst.selectOne("> [type=b] > [type=ba]"),
			(cst.children[2] as CstNode).children[1],
		);
		assert.equal(
			cst.selectOne("> [type=b][value=b2]")?.selectOne("> [type=ba]"),
			(cst.children[2] as CstNode).children[1],
		);
		assert.equal(
			cst
				.selectOne(":scope > [type=b][value=b2]")
				?.selectOne(":scope > [type=ba]"),
			(cst.children[2] as CstNode).children[1],
		);
		assert.deepEqual(cst.selectAll("> [type=b]"), [
			cst.children[1],
			cst.children[2],
		]);
		assert.deepEqual(cst.selectAll("[type=b]"), [
			cst.children[1],
			cst.children[2],
			(cst.children[2] as CstNode).children[0],
		]);
		assert.equal(cst.selectOne("[type=ba]")?.selectParent("[type=a]"), cst);
	});

	test("select direct children and :has after moving a node", () => {
		const nested = new CstNode("token", { type: "hit" });
		const branch = new CstNode("node", { type: "branch" }, nested);
		const first = new CstNode("node", { type: "hit" });
		const second = new CstNode("token", { type: "hit" });
		const root = new CstNode(
			"node",
			{ type: "root" },
			branch,
			first,
			" ",
			second,
		);

		assert.equal(root.selectOne("[type=hit]"), nested);
		assert.equal(root.selectOne(":scope > [type = hit]"), first);
		assert.deepEqual(root.selectAll("> [type=hit]"), [first, second]);
		assert.deepEqual(root.selectAll("node:has(> [type=hit])"), [root, branch]);
		assert.deepEqual(root.selectAll("> [type=HIT]"), []);
		assert.deepEqual(root.selectAll("> [type=HIT i]"), [first, second]);

		branch.append(first);
		root.remove(second);
		assert.equal(root.selectOne("> [type=hit]"), undefined);
		assert.deepEqual(root.selectAll("node:has(> [type=hit])"), [branch]);
		assert.deepEqual(branch.selectAll("> [type=hit]"), [nested, first]);
	});

	test("select siblings from a scoped subtree", () => {
		const anchor = new CstNode("node", { type: "anchor" });
		const adjacent = new CstNode("node", { type: "adjacent" });
		const later = new CstNode("token", { type: "later" });
		const root = new CstNode(
			"node",
			{ type: "root" },
			anchor,
			" ",
			adjacent,
			later,
		);

		assert.equal(anchor.selectOne(":scope + node"), adjacent);
		assert.deepEqual(anchor.selectAll("~ token, + node"), [adjacent, later]);
		assert.deepEqual(anchor.selectAll(":scope, ~ token, + node"), [
			anchor,
			adjacent,
			later,
		]);
		assert.deepEqual(root.selectAll(":not(*)"), []);
		assert.throws(() => root.selectOne("> [type=hit"));
	});

	test("select from a tree deeper than the JavaScript call stack", () => {
		const leaf = new CstNode("token", { type: "leaf" });
		let root = leaf;
		for (let i = 0; i < 12_000; i++) {
			root = new CstNode("node", { type: "branch" }, root);
		}

		assert.equal(root.selectOne("token"), leaf);
		assert.deepEqual(root.selectAll("token"), [leaf]);
		assert.equal(leaf.selectParent("node:root"), root);
		assert.equal(leaf.selectParent("[type=branch]"), leaf.parent);
		assert.equal(root.selectParent("["), undefined);
	});

	test("test remove", () => {
		const cst = CstNode.parseJSON([
			"node",
			{ type: "a" },
			[
				"node",
				{ type: "b", value: "b2" },
				["node", { type: "b", value: "b3" }],
				["node", { type: "ba", value: "ba1" }],
				["node", { type: "ba", value: "ba2" }],
				["node", { type: "ba", value: "ba3" }],
			],
		]);
		const nodeB = cst.selectOne("> [type=b]") as CstNode;
		cst.remove(nodeB);
		assert.equal(cst.selectOne("> [type=b]"), undefined);
	});

	test("test text", () => {
		const cst = CstNode.parseJSON([
			"node",
			{ type: "a" },
			[
				"token",
				{ type: "b" },
				["trivia", { type: "s" }, " "],
				"xxx",
				["trivia", { type: "e" }, " "],
			],
			["token", { type: "b" }, "yyy"],
		]);
		assert.deepEqual(cst.text(), "xxxyyy");
		assert.deepEqual(cst.selectOne("token")?.text(), "xxx");
		assert.deepEqual(cst.selectOne("trivia")?.text(), "");
	});

	test("test textAll", () => {
		const cst = CstNode.parseJSON([
			"node",
			{ type: "a" },
			[
				"token",
				{ type: "b" },
				["trivia", { type: "s" }, " "],
				"xxx",
				["trivia", { type: "e" }, " "],
			],
			["token", { type: "b" }, "yyy"],
		]);
		assert.deepEqual(cst.textAll(), ["xxx", "yyy"]);
	});

	test("test toJSONString", () => {
		const cst = CstNode.parseJSON([
			"node",
			{ type: "a", value: "b", alpha: "c" },
		]);
		assert.equal(
			cst.toJSONString(),
			'["node", { "type": "a", "alpha": "c", "value": "b" }]',
		);
	});

	test("omit undefined attributes when serializing and cloning", () => {
		const meta = new CstNode("meta", { omitted: undefined });
		const cst = new CstNode(
			"node",
			{ type: "root", omitted: undefined, count: 0, enabled: false, text: "" },
			meta,
		);
		const json = cst.toJSONString();
		assert.deepEqual(JSON.parse(json), [
			"node",
			{ type: "root", count: 0, enabled: false, text: "" },
			["meta", {}],
		]);
		const copy = cst.clone();
		assert.notEqual(copy, cst);
		assert.equal(copy.toJSONString(), json);
	});

	test("test toPlainString", () => {
		const cst = CstNode.parseJSON([
			"node",
			{ type: "a" },
			[
				"token",
				{ type: "b" },
				["trivia", { type: "s" }, "["],
				"xxx",
				["trivia", { type: "e" }, "]"],
			],
			["token", { type: "b" }, "yyy"],
		]);
		assert.deepEqual(cst.toPlainString(), "[xxx]yyy");
	});
});
