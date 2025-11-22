// store.ts
// Persistence layer for Σ-Calculus using Git plumbing commands.
// All functions interact with a Git repository in a specified working directory.

export type Sha = string;

/**
 * A simplified git command executor.
 */
async function git(cwd: string, ...args: string[]): Promise<string> {
    const command = new Deno.Command("git", {
        args,
        cwd,
        stdout: "piped",
        stderr: "piped",
    });
    const { code, stdout, stderr } = await command.output();
    if (code !== 0) {
        throw new Error(`Git command failed: git ${args.join(" ")}\n${new TextDecoder().decode(stderr)}`);
    }
    return new TextDecoder().decode(stdout).trim();
}

/**
 * Initializes a new Git repository if one doesn't exist.
 */
export async function initRepo(cwd: string): Promise<void> {
    try {
        await Deno.stat(`${cwd}/.git`);
    } catch (e) {
        if (e instanceof Deno.errors.NotFound) {
            await git(cwd, "init");
        } else {
            throw e;
        }
    }
}

/**
 * Stores content as a Git blob and returns its SHA.
 */
export async function storeBlob(cwd: string, content: string | Uint8Array): Promise<Sha> {
    const command = new Deno.Command("git", {
        args: ["hash-object", "-w", "--stdin"],
        cwd,
        stdin: "piped",
        stdout: "piped",
        stderr: "piped",
    });
    const child = command.spawn();
    
    const writer = child.stdin.getWriter();
    await writer.write(typeof content === 'string' ? new TextEncoder().encode(content) : content);
    await writer.close();

    const { code, stdout, stderr } = await child.output();
    if (code !== 0) {
        throw new Error(`Git hash-object failed: ${new TextDecoder().decode(stderr)}`);
    }
    return new TextDecoder().decode(stdout).trim();
}

/**
 * Creates a Git tree from a map of paths to blob SHAs and returns its SHA.
 */
export async function createTree(cwd: string, tree: Map<string, Sha>): Promise<Sha> {
    let treeDefinition = "";
    for (const [path, sha] of tree.entries()) {
        treeDefinition += `100644 blob ${sha}\t${path}\n`;
    }
    
    const command = new Deno.Command("git", {
        args: ["mktree"],
        cwd,
        stdin: "piped",
        stdout: "piped",
        stderr: "piped",
    });
    const child = command.spawn();
    const writer = child.stdin.getWriter();
    await writer.write(new TextEncoder().encode(treeDefinition));
    await writer.close();

    const { code, stdout, stderr } = await child.output();
    if (code !== 0) {
        throw new Error(`Git mktree failed: ${new TextDecoder().decode(stderr)}`);
    }
    return new TextDecoder().decode(stdout).trim();
}

/**
 * Creates a Git commit and returns its SHA.
 */
export async function createCommit(cwd: string, treeSha: Sha, message: string, parents: Sha[] = []): Promise<Sha> {
    const parentArgs = parents.flatMap(p => ["-p", p]);
    return await git(cwd, "commit-tree", treeSha, ...parentArgs, "-m", message);
}

/**
 * Creates or updates a branch to point to a specific commit SHA.
 */
export async function createBranch(cwd: string, branchName: string, commitSha: Sha): Promise<void> {
    await git(cwd, "update-ref", `refs/heads/${branchName}`, commitSha);
}

/**
 * Checks if a branch exists.
 */
export async function branchExists(cwd: string, branchName: string): Promise<boolean> {
    try {
        await git(cwd, "show-ref", "--verify", `refs/heads/${branchName}`);
        return true;
    } catch (_e) {
        return false;
    }
}
