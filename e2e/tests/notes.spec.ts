import { test, expect, person, type Rig } from './fixtures';

const notes = (r: Rig) => r.app.getByLabel('Notes', { exact: true });
const stored = async (r: Rig): Promise<string> => (await r.api('GET', `/workspaces/${r.workspaceId}/notes`)).text;

test('NOTE-1 notes save themselves and are there after a reload', async ({ space }) => {
    await notes(space).fill('Call the printer\nBook the room');
    await expect(space.app.getByText('Saved', { exact: true })).toBeVisible();
    await space.app.reload();
    await expect(notes(space)).toHaveValue('Call the printer\nBook the room');
});

test('NOTE-2 leaving right after typing does not lose the text', async ({ space }) => {
    await notes(space).fill('Typed in a hurry');
    await space.switchTo('Beta');
    await expect.poll(() => stored(space)).toBe('Typed in a hurry');
    await expect(notes(space)).toHaveValue('Typed in a hurry');
});

test('NOTE-3 when two people write at once, neither text is lost silently', async ({ space }) => {
    const other = await person(space);
    await space.share(other);
    await notes(space).fill('Start');
    await expect.poll(() => stored(space)).toBe('Start');

    // Hold back the app's refresh, so it still shows the old text while the other person saves
    let release = () => {};
    const hold = async () => {
        const gate = new Promise<void>((r) => { release = r; });
        await space.app.route('**/notes', async (route) => {
            if (route.request().method() === 'GET') await gate;
            await route.continue().catch(() => {});
        });
    };
    const otherWrites = async (text: string) => {
        const { version } = await other.api('GET', `/workspaces/${space.workspaceId}/notes`);
        await other.api('PUT', `/workspaces/${space.workspaceId}/notes`, { text, version });
    };
    const warning = space.app.getByText('Someone else changed these notes');

    await hold();
    await otherWrites('Theirs');
    await notes(space).fill('Mine');
    await expect(warning).toBeVisible();
    expect(await stored(space)).toBe('Theirs');
    await space.app.getByRole('button', { name: 'Keep mine' }).click();
    await expect.poll(() => stored(space)).toBe('Mine');
    await expect(warning).toHaveCount(0);

    await otherWrites('Theirs again');
    await notes(space).fill('Mine again');
    await expect(warning).toBeVisible();
    await space.app.getByRole('button', { name: 'Use theirs' }).click();
    await expect(notes(space)).toHaveValue('Theirs again');
    release();
    await space.settle();
    await expect(notes(space)).toHaveValue('Theirs again');
    expect(await stored(space)).toBe('Theirs again');
});
