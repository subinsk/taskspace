# Chrome Web Store listing

What to enter in the [developer dashboard](https://chrome.google.com/webstore/devconsole). Pictures are in
[assets/store](../assets/store).

## Before you upload
- Build `extension.zip` as described in [DEPLOYMENT.md](DEPLOYMENT.md). Raise `version` in
  `taskspace-extension/src/manifest.json` for every upload after the first.
- The website must be live: the reviewer signs in there.
- Enter and verify a contact address on the dashboard's **Settings** page.

## Store listing tab

**Title and summary** come from the manifest.

**Description**

> TaskSpace gives each project its own tabs.
>
> Make a space for a project and put its tabs in groups. When you switch to a group, its tabs come
> back just as you left them, and the others step out of sight. They are saved too, so they are still there after a
> restart, or on another computer where you sign in.
>
> • Tabs are saved as you browse. There is no save button.
> • Switch project in one click. Pinned tabs stay where they are.
> • Use the keyboard on any page: Alt+S to search or pick a project, Alt+A for the previous one, Alt+N for a new space,
>   Alt+W to put the project away.
> • Give a project a window of its own when you need two side by side.
> • Search every tab, saved link and group in one place.
> • Keep links and notes next to the project they belong to.
> • Closed something by mistake? Bring back an earlier set of tabs from the group's history.
> • Share a space with other people. They see its groups, links and notes, never your tabs.
>
> The tabs of your other projects wait in one minimized window. They keep using memory there; Chrome's Memory Saver can
> reduce that.
>
> You need a free TaskSpace account. TaskSpace shows no ads and does not sell your data.

**Category**: Workflow & Planning. **Language**: English.

**Graphics**

| Field | File |
|---|---|
| Store icon (128×128) | `taskspace-extension/public/icons/icon128.png` |
| Screenshots (1280×800) | `1-project.png`, `2-another-project.png`, `3-search.png`, `4-share.png`, `5-website.png` |
| Small promo tile (440×280) | `small-promo-tile.png` |

**Homepage URL**: the live website. **Support URL**: https://github.com/subinsk/taskspace/issues

## Privacy tab

**Single purpose**

> TaskSpace saves the user's open tabs into groups, one per project, and swaps the open tabs when the user switches group.

**Permission reasons**

| Permission | Reason to enter |
|---|---|
| `tabs` | Reads the address, title and icon of open tabs to save them in the user's active group, and opens, hides, closes and orders tabs when the user switches group. |
| `storage` | Keeps the user's sign-in, the list of saved tabs, and changes not sent yet, so nothing is lost when the browser closes or is offline. |
| `alarms` | Sends and receives changes regularly, so the same tabs show on each of the user's computers. |
| Host permission | The one address is TaskSpace's own server, where the user's tabs are saved. The content script runs only on TaskSpace's own website, which is the extension's screen. |

**Remote code**: No, I am not using remote code.

**Data usage**: tick these three.
- Personally identifiable information: name and email address of the account.
- Authentication information: the sign-in token.
- Web history: address, title and icon of the tabs that are saved.

Then tick all three statements: data is not sold, not used for anything unrelated to the single purpose, and not used for
credit decisions. They match the [privacy policy](PRIVACY_POLICY.md).

**Privacy policy URL**: the live website followed by `/privacy`.

## Test instructions tab

Enter the username and password of the reviewer's account. Keep that account: every update is reviewed too. Never write
its password in this repository.

> 1. Install the extension. The TaskSpace website opens in a pinned tab.
> 2. In that tab, open https://taskspace-red.vercel.app/login?password and use the account above.
> 3. You land in a group. Open a few websites in new tabs: they appear in the group.
> 4. Choose "New group" in the sidebar and open it: the first group's tabs move to a minimized
>    window.
> 5. Click the first group: its tabs come back, without loading again. Alt+A does the same from any page.
>
> The first page can take up to a minute to answer if the server has been idle.
