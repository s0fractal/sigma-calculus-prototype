// runtime.ts
// The core runtime for executing Σ-Calculus rules.

import * as store from "./store.ts";
import { parse } from "https://deno.land/std/yaml/parse.ts";
import * as path from "https://deno.land/std/path/mod.ts";

// --- Type Definitions for Signatures ---
interface File {
    sig: "File";
    path: string;
    content: string;
    meta?: Record<string, unknown>;
}

interface Branch {
    sig: "Branch";
    name: string;
    head: Sha;
}

type Sha = store.Sha;

// Represents a parsed rule from a YAML file.
interface Rule {
    rule: string;
    input: string[];
    output: string[];
    transform: Record<string, any>; // Using 'any' for prototype simplicity
    constraints: Record<string, unknown>[];
}

/**
 * The context for a runtime operation.
 */
interface Context {
    repoPath: string;
    enforcement: "strict" | "suggest";
}

/**
 * Loads and parses a rule definition from a YAML file.
 */
async function loadRule(filePath: string): Promise<Rule> {
    const content = await Deno.readTextFile(filePath);
    return parse(content) as Rule;
}

/**
 * A very simple expression evaluator for the `transform` block.
 */
async function evaluateExpression(expr: string, file: File, ctx: Context): Promise<string | Map<string, Sha>> {
    if (expr === "Map.from([[File.path, storeBlob(File.content)]])") {
        const blobSha = await store.storeBlob(ctx.repoPath, file.content);
        return new Map([[file.path, blobSha]]);
    }
    
    const concatMatch = expr.match(/concat\(\"([^\"]+)\", normalize\(File.path\)\)/);
    if (concatMatch) {
        const normalizedPath = file.path.replace(/[\/\.]/g, "-");
        return `${concatMatch[1]}${normalizedPath}`;
    }

    throw new Error(`Unknown expression: ${expr}`);
}


/**
 * Ω Operator: ApplyRule
 * Applies a given rule to a set of input signatures.
 */
export async function applyRule(rule: Rule, inputs: { File: File }, ctx: Context): Promise<Branch> {
    if (rule.rule !== "BranchPerFile") {
        throw new Error("This prototype runtime only supports the 'BranchPerFile' rule.");
    }

    const file = inputs.File;
    console.log(`[Runtime] Applying rule "${rule.rule}" to file "${file.path}"`);

    const branchName = await evaluateExpression(rule.transform.name, file, ctx) as string;
    if (await store.branchExists(ctx.repoPath, branchName)) {
        if (ctx.enforcement === 'strict') {
            throw new Error(`Constraint violation: Branch "${branchName}" already exists.`);
        } else {
            console.log(`[Runtime] Warning: Branch "${branchName}" already exists. Skipping creation.`);
            return { sig: "Branch", name: branchName, head: "EXISTING_HEAD_SHA_PLACEHOLDER" };
        }
    }
    
    console.log(`[Runtime] Evaluating transform...`);
    const treeInput = await evaluateExpression(rule.transform.head.tree.expression, file, ctx) as Map<string, Sha>;
    const treeSha = await store.createTree(ctx.repoPath, treeInput);
    console.log(`[Runtime]   - Created tree: ${treeSha}`);

    const commitMeta = rule.transform.head.meta;
    const commitMessage = `Σ-Derivation: ${rule.rule}\n\n${JSON.stringify(commitMeta)}`;
    const commitSha = await store.createCommit(ctx.repoPath, treeSha, commitMessage);
    console.log(`[Runtime]   - Created commit: ${commitSha}`);

    await store.createBranch(ctx.repoPath, branchName, commitSha);
    console.log(`[Runtime]   - Created branch: "${branchName}"`);

    const outputBranch: Branch = {
        sig: "Branch",
        name: branchName,
        head: commitSha,
    };

    console.log(`[Runtime] Rule application successful.`);
    return outputBranch;
}

/**
 * Main execution function for the prototype.
 */
export async function run() {
    const CWD = path.resolve("./test_repo");
    const ctx: Context = { repoPath: CWD, enforcement: 'strict' };

    console.log("--- Initializing Σ-Calculus Runtime ---");
    await Deno.remove(CWD, { recursive: true }).catch(() => {});
    await Deno.mkdir(CWD, { recursive: true });
    await store.initRepo(CWD);

    console.log("\n--- Loading Rule Definition ---");
    const rule = await loadRule("./rules/branch-per-file.yaml");
    console.log(`Loaded rule: "${rule.rule}"`);

    console.log("\n--- Creating Input Signature Instance (File) ---");
    const inputFile: File = {
        sig: "File",
        path: "main.ts",
        content: `console.log("hello from Σ-Calculus!");`,
    };
    console.log("Input:", inputFile);

    console.log("\n--- Executing Operator: ApplyRule ---");
    const result = await applyRule(rule, { File: inputFile }, ctx);
    
    console.log("\n--- Derivation Result (Branch Signature) ---");
    console.log(result);

    console.log("\n--- Verification: Checking Git state ---");
    const branchExists = await store.branchExists(CWD, result.name);
    console.log(`Branch "${result.name}" exists: ${branchExists}`);

    if (branchExists) {
        console.log("\n✅ Success! The BranchPerFile rule was successfully applied.");
    } else {
        console.log("\n❌ Failure! The expected branch was not created.");
    }
}
