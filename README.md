# Argo for Wollie

**Version 0.4.1** supports native settings shortcuts in SDK 0.7.1. To access notice attachments, select a notice with files and choose the trusted shortcut. Any login and file access happens outside the mini app.

Argo is a standalone teacher workspace with an Italian interface. It uses the public **mini/service-v1** contract and requires a compatible Wollie client, a server with the Argo service enabled over HTTPS and at least one linked school. This project has no affiliation with Argo Software.

## Version and installation

Argo 0.4.1 requires Wollie server 0.7.22 or later with Argo service 0.4.0 enabled. Update the server before installing the mini app. On earlier servers keep your current package.

[**Install Argo 0.4.1 in Wollie**](https://simonerom.github.io/Wollie-releases/install/#simonerom/Wollie-App-Argo/0.4.1) · [Download the signed package](https://github.com/simonerom/Wollie-App-Argo/releases/download/v0.4.1/app.wollie) · [SDK 0.7.1](https://github.com/simonerom/Wollie-SDK/tree/v0.7.1)

Use Wollie build 208 or later and a compatible HTTPS server offering `mini/service-v1` with Argo enabled. Managed Cloud currently allows consultation only. For the manual path choose **Apps → Discover → Install from GitHub**, enter `simonerom/Wollie-App-Argo` and select `0.4.1`. Check the green verification badge and permissions, then select the schools this installation may use.

For an in-place upgrade of the [0.2.0 read-only agenda](https://github.com/simonerom/Wollie-App-Argo/releases/tag/v0.2.0), use the same repository and teacher profile. Resolve outstanding requests before updating or disabling the app. A local package import has a separate installation identity.

Schools belong to the authenticated teacher on the selected server. Updating this app leaves the original connections, archived data and built-in workspace in place. Select the same schools during review. A new authorization may be needed if the school revoked the session or the account changed. Credentials, school connection keys and final approval controls remain in Wollie. A Cloud profile has its own connections. A host without write permission offers consultation only.

## Everyday use

Select the school, class and date in the top panel. Scroll the section bar horizontally on a phone. An unambiguous current or upcoming lesson can open attendance automatically when all authorized timetables and local bell times are available. For other cases, verify the class and date manually. The offline preview starts on the journal for a fixed sample day.

| Section | Consult | Request for approval |
| --- | --- | --- |
| Registro | Personal periods, class topics and homework, personal notes, colleagues’ signatures and shared topics | Sign or unsign one eligible personal period, add a signed period or switch subjects. Add or replace topics and homework for a signed lesson. Private text has its own destination. |
| Appello, Alunni, Docenti | Hourly attendance, enrollment and staff assignments | Use the signed period in Registro for a new entry or late arrival. |
| Agenda | Events filtered by author and family visibility | Create a class reminder, modify or move your own reminder, or request its deletion. |
| Voti | Written and practical assessments and marks, including visible co-teacher assessments, plus oral marks on the selected day | Select a signed period in Registro to propose one written, practical or oral batch. Include one name and mark per line, separated by a vertical bar. |
| Storico | Search a date range in one class or across the school | Consultation only. |
| Ricevimento | Slots, periodicity and bookings | Propose a single session or weekly availability. |
| Orario | Teaching timetable and bell times | Propose local bell times and closed dates in Wollie. |
| Bacheca | Messages, deadlines and attachment names | Consultation only. Open attachments in the trusted workspace. |

**Every change requires a separate review in Wollie.** The app can only prepare a proposal. A pending receipt does not indicate a successful change. Open the trusted review, verify the school, date, recipient scope and exact fields, and confirm or cancel there. For a grade batch one confirmation covers the reviewed list. If the result is unclear, check the operation in Wollie and didUP before trying again. The mini app never retries a write. It cannot change a colleague’s records, daily absences, exits or existing marks.

**Changing a signature.** In Registro choose a blank period of your own on or before today in the connected school year. Use **Cambia firma** to change subjects. The review shows both steps for that period. Wollie adds and verifies the new signature before trying to remove the original one. An interruption may leave both signed. Check didUP if the result is unclear. Use **Aggiungi e firma** to sign an extra period in person. Use didUP directly for populated lessons, substitutions, online lessons, locks or PIN requirements. This workflow never deletes a lesson.

**Shared records.** Open **Firme e argomenti dei colleghi** for the selected day. In Voti, use **Prove dei colleghi** or **Orali del giorno**. Only records supplied to the connected teacher by didUP can appear. A missing result says nothing about whether a colleague entered a grade. Personal notes of other teachers are excluded.

Use **Argo → App settings** for school connections, personal labels, bell times on self-hosted servers, notice attachments and recovery exports. The host retains its own chat tools and recovery process. A saved copy appears with its capture time. Refresh the live source before preparing changes.

## Develop without the Wollie host repository

Install Python 3.11+ and use a local checkout of [Wollie SDK](https://github.com/simonerom/Wollie-SDK) with the service contract. The SDK [service guide](https://github.com/simonerom/Wollie-SDK/blob/main/SERVICES.md) explains operation arguments and the preview bridge.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ../Wollie-SDK
python -m unittest -v test_argo
mkdir -p dist
python -m wollie_sdk.mini_cli check .
python -m wollie_sdk.mini_cli pack . --out dist/app.wollie
python -m wollie_sdk.mini_cli preview . --out dist/preview.html
```

Open `dist/preview.html`. The two fictional schools have identical class IDs and distinct content. Liceo Nord supports pending proposals. Liceo Sud is read-only. Try the signed civic education lesson alongside the unsigned scheduled period, class 3B for a saved copy, and the calendar for three visibility states. The fixture date is 17 December 2026. Other dates and periods without an exact sample return unavailable. No provider traffic or account is required.

The ready-to-pack `index.html` is generated from readable files in `src/`. To rebuild after editing, install Node 22 and run the following. Chrome is only needed for the browser checks. Set `CHROME` to an installed executable.

```sh
npm install --no-save --no-package-lock esbuild@0.28.2 playwright-core
node build.cjs
python -m wollie_sdk.mini_cli preview . --out dist/current.html
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node test_ui.cjs dist/current.html
```

The tests exercise the SDK preview with fictional data, including all thirteen types of proposed change. They cannot establish that a specific school's register accepts a proposal. Never add credentials, live identifiers, real marks or school records to fixtures.

The `legacy/` directory contains the previous 0.2.0 implementation and its original connector policy for reference. It is excluded from the three-file package.


## Server component

This version requires client 208 or later, host 0.7.22 or later and service API 1, schema 1. The three-file mini app and the [reviewed service](service/README.md) build separately. Updating the mini app never replaces a server component. Existing connections, data and confirmation history stay with the same profile.
