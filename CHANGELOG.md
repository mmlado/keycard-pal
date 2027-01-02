# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- What's on this Keycard? in the Keycard menu shows what a card reports without its PIN, then offers the step that fits: initialize, set up a key pair, unblock the PIN, factory reset, or check the fingerprint and name
- Seed XOR in the key pair menu combines two or more parts of 12, 18 or 24 words, shows the last word and the fingerprint of the result, and imports it to the Keycard or verifies it against the card
- A swap through Uniswap's SwapProxy shows the token it takes and the router commands it runs, and warns when the contract is not a known SwapProxy
- The review shows Pay Portion Full Precision and each V2 and V3 swap's minimum hop prices on Universal Router 2.1 and later, and Unwrap WETH Exact and amounts set by Resolve on 2.3.1
- A Universal Router call without a deadline shows its commands like one with a deadline
- A Universal Router V4 swap shows each of its actions with its tokens, amounts, pools, hooks and recipient
- A Socket Gateway call shows the controller or route it runs, the function it calls with its arguments, and the fee and fee token
- A WIF or XPRV key, hex entropy or password derived with BIP85 shows its QR code once revealed
- Copy for hex entropy and passwords derived with BIP85, off until allowed under Clipboard in Settings, which also sets when a copy is cleared
- A clear-signing descriptor that uses features of a newer ERC-7730 version shows a warning and those fields as written, and does not replace the app's own Universal Router, SwapProxy, Safe, Socket Gateway, Permit or SafeTx review

### Changed

- A clear-signing summary sentence is shown however long the descriptor's own wording is; only the values it fills in are limited to 200 characters
- Updated semver and es-toolkit, flagged by Dependabot
- A Universal Router command shows its tokens, amounts in token units and recipients instead of its parameters by name and type
- An inner call without data shows "None" in its Data row
- A clear-signing field over an empty array shows no row instead of a dash, and a group heading with nothing under it is left out

### Fixed

- A UR code that declares a huge size, scanned or opened as a `ur:` link, no longer freezes the app
- The app no longer closes after the PIN when a recovery phrase, SLIP39 shares or a generated key pair is loaded onto the Keycard (Android)
- A release build takes no WalletConnect Project ID from the build environment, so the App Store app, like the Android apps, uses WalletConnect only with your own Reown Project ID from Settings
- A WalletConnect review opened over a half-filled form closes on the first Reject and after signing
- A card the phone reports twice no longer opens "Nothing to send to the card" over a finished read
- A clear-signing yes/no value shows its label when the descriptor writes its keys `True` and `False`
- An NFT transfer or approval described by a clear-signing descriptor no longer shows the contract as a token contract with "Add token"
- A request with a very large number of inner calls no longer freezes the review
- A call whose array offsets all point at one value no longer freezes the review
- A call whose values overlap, or whose data ends before its values do, is shown as written under a warning
- A call holding a value that does not fit its type, such as a yes/no of 2, is shown as written under a warning
- A clear-signing descriptor whose signature nests its types very deep no longer freezes the review
- A call with no arguments followed by a few stray bytes is decoded like one without them
- A Universal Router command is named by the router version it is sent to; at an address not in Uniswap's Universal Router deployment files, only the commands every version shares are named
- An address in a review that waited for an imported or downloaded clear-signing registry is shrunk to one line like any other, instead of wrapping by a character
- An address shrunk to one line is fitted again when the window width or the text size changes, instead of wrapping or staying smaller than it needs to be
- A screen reader names each switch in Settings by its label

## [1.19.0] - 2026-12-11

### Added

- A clear-signing descriptor can take a value from one of its maps, such as Aave V4's token for a reserve
- A signature or key QR code is shown at full brightness with the screen kept on
- A QR code of several parts shows a tip to hold both devices steady
- Export of ten Ethereum addresses to Backpack, with a note that Backpack lists only the addresses that hold funds
- Both Android apps are on Zapstore
- A `ur:` link opens the request's review, and on Android so does a UR code shared as text from a scanner app; a code of several parts opens the scanner

### Changed

- The bundled clear-signing registry adds Aave V4, Circle CCTP V2 on more chains, Uniswap Permit2 approvals, WETH on Base and Optimism, USDT OFT transfers, Tycho Router V3, Cleave, Socket, USD8 and CosmiX, and Arbitrum, Polygon, Railgun, Blur and Pendle contracts
- Updated ws, terser, fast-xml-parser, typescript-eslint, minimatch and cross-spawn, flagged by Dependabot

### Fixed

- Android devices without host card emulation, and without Wi-Fi for the full flavor, can install the app
- The scanner skips a QR code that starts with `ur:` but is not a valid UR, and keeps reading
- The scanner starts over on a part of another animated code
- An animated code whose parts fail their checksum opens an error

## [1.18.0] - 2026-11-19

### Added

- The review decodes Safe MultiSend batches and execTransaction calls, warning on delegate calls except into a known MultiSend
- A 12- or 24-word BIP85 phrase can be shown as a SeedQR
- Developer card options in Settings lock and unlock applet installs on a Developer card (Android, applet 4.0)
- Settings lists the bundled tokens, filtered by chain, symbol or address

### Changed

- The SafeTx review decodes its call the same way and names its digest the safeTxHash
- The Welcome screen is a set of swipeable slides, which About opens again under How it works
- The bundled clear-signing registry adds Safe 1.5.0 on more chains, Chainlink's LINK token and staking pool, and stake.link's LINK migration
- fdroid.keycardpal.com serves only the ABI split APKs and archives older releases
- Updated bitcoinjs-lib and fast-xml-parser, flagged by Dependabot

### Removed

- The Solana tokens and their logos from the bundled token list

### Fixed

- The NFC sheet says "Tap your Keycard" once, and shows no check mark over a screen with its own result (Android)
- QR codes keep their light margin in dark mode on MIUI and fit a screen wider than tall
- A generated PUK has every digit equally likely, from the card's random bytes on applet 4.0
- The first generated SLIP39 share counts down its review time, and on Android the keyboard closes before the PIN pad after SLIP39 Import or Verify
- The PSBT review takes its network from every input and refuses inputs that name different networks

## [1.17.0] - 2026-11-10

### Added

- Custom tokens: an ERC-20 token the app does not know can be added in Settings or from the review, so its amounts show with a symbol

### Changed

- Token amounts in the review are exact instead of rounded to four decimals
- The About screen, the README and the store listings say that the Keycard team has provided equipment for the app's development
- The Android app's Keycard entries open keycard.tech and name it, as on iOS, instead of a "Buy a Keycard" link to the shop
- Seeds, SLIP39 secrets and key pairs prepared for the card are zeroed in memory once they are used or abandoned
- Updated vulnerable dependencies flagged by Dependabot and npm audit (brace-expansion, qs, shell-quote, pbkdf2, source-map-js, launch-editor, sharp, joi, body-parser, zod)
- The bundled clear-signing registry is updated: Rocket Pool and Livepeer, Safe 1.5.0, and the ERC-8128 delegation message

### Removed

- The affiliate link and its Advertisement labels

### Fixed

- A Bitcoin export imports as a mainnet xpub in wallets that read a missing coin network as testnet, such as Bitcoin Safe
- Every contributor on the About screen links to their GitHub profile, including those who committed under a personal email
- A clear-signing review shows another chain's 32-byte address, such as a Solana token in an Across deposit, as written instead of as a shortened Ethereum address
- A clear-signing value the descriptor's list of names does not cover shows as a decimal number instead of hex

## [1.16.0] - 2026-11-02

### Added

- Derive with BIP85, under Keycard, for Keycards with applet 4.0 or later: a 12, 18 or 24-word BIP39 recovery phrase, a Bitcoin WIF or BIP32 XPRV private key, 32 or 64 bytes of hex entropy, or a Base64 password, by index
- Both Android builds are on f-droid.org, signed with the same certificate as the GitHub release
- Pairing slots can unpair every other device in one tap, after a confirmation

### Changed

- WalletConnect typed data that cannot be signed and an Ethereum transaction that does not decode open the review with the reason, instead of being refused at once or failing at scan
- Verifying a recovery phrase or SLIP39 shares ends on a screen with a check mark or an X instead of a toast
- The backup check of a generated key pair, and importing or verifying a recovery phrase, show a preparing step before the tap instead of pausing with nothing on screen
- Screens that take typing move with the keyboard as it slides in and out, and keep their button 24 above the keyboard and 16 above the bottom inset, the same on Android and iOS
- The store descriptions, the README and the F-Droid `NonFreeNet` reason list the clear-signing registry download among the optional network features
- WalletConnect starts with the SDK's telemetry switched off and sends no telemetry event when it starts
- The store descriptions, the README and the privacy policy describe BIP-85 derivation, and say that the key on the card never leaves it instead of that no private key ever reaches the phone

### Fixed

- On Android 12 to 14, the status bar shows the app background instead of a black band
- The EIP-712 review leaves out message values the signature does not cover, and says so, instead of showing them as signed
- The header back arrow and iOS swipe-back during a tap on Pairing slots, the recovery phrase and SLIP39 screens, Settings and Initialize cancel the tap and keep the screen, like hardware back
- On iOS, the header back arrow and swipe-back step a PIN form or confirmation back, like hardware back, instead of leaving a screen that then would not open again
- On iOS, addresses, BIP85 passwords, license texts and the Keycard log are shown in a monospaced font instead of the system font
- An Ethereum message, typed data or bare hash is reviewed under "Review message" with "Sign message" or "Sign hash" instead of as a transaction, and a request that cannot be signed is titled "Review request" and named by no transaction type
- On Android, a Keycard is read again after the app is left with back and reopened right away
- An Ethereum sign request with an unknown data type is refused instead of signed as a bare digest
- Back on an unpair confirmation in Pairing slots closes it instead of leaving the screen
- Pairing slots lists the card's own number of slots on applet 3.1, 5 or 100, instead of always 10
- Generating a key pair or SLIP39 shares on a Keycard that already holds a key is refused at the first tap, before any words are shown, instead of at the write
- WalletConnect typed data is signed under its declared EIP712Domain, giving the same signature as over QR, and typed data that names no primaryType or that the signature would not fully cover is refused with the reason
- EIP-712 typed data whose declared EIP712Domain gives a domain field another type than EIP-712's, repeats one or adds one EIP-712 does not define is refused with the reason, and no clear-signing entry describes it
- No clear-signing entry describes EIP-712 typed data whose declared EIP712Domain lists the standard fields in another order
- A legacy Ethereum transaction that is not an unsigned EIP-155 one, or a transaction whose recipient is not 20 bytes, is refused instead of signed, and a legacy transaction for a chain ID above 2^31 is signed with a `v` that names its chain
- A WalletConnect request left by back, swipe or Go back is rejected, so the next request in the session is shown instead of refused as busy, and back on the success sheet after signing sends the dApp the signature instead of a rejection
- Cancel on Apple's NFC sheet leaves the signing, key export, key generation, Pairing slots and WalletConnect pairing screens and rejects the WalletConnect request or proposal it was for, and Cancel after a refused tap leaves Change PIN, Unblock PIN and Initialize instead of stepping back through the form
- Cancel during a tap no longer brings the error sheet back when the command already sent to the card fails afterwards
- With a WalletConnect request or proposal open, Unblock PIN and Don't have a Keycard? from the NFC sheet stay open instead of returning to the Dashboard
- Try again after the card refuses a PIN, PUK or pairing secret change, or after a refused or interrupted key pair load, sends the secret or the key pair again instead of an empty one or failing, and finishes when the interrupted load had already reached the card
- The success sheet after signing, key export and unpairing names what was done instead of an empty line, and on iOS so does Apple's NFC sheet, after verifying too, instead of "Success"
- The signing and key export screen's title reads "Enter Keycard PIN" only while the PIN pad is up
- Pairing slots offers Open NFC Settings when NFC is off, and unpairing refuses a different Keycard than the one listed, no longer reports a slot the card refused as unpaired, and forgets this phone's pairing also when the list did not mark its slot
- A Settings text field that cannot be stored says so under the field instead of failing silently
- The key pair sizes, Generate SLIP39 shares, WalletConnect's Confirm and the pairing secret's Continue show the NFC mark, like every other action that starts a Keycard tap
- A WalletConnect pairing whose Project ID the relay refuses ends with the relay's reason instead of spinning
- A WalletConnect Project ID saved in Settings is used by the next pairing without restarting the app

## [1.15.1] - 2026-10-20

### Changed

- The bundled clear-signing registry is updated: LI.FI and Morpho on more networks, and Ophis swap orders

### Fixed

- The app opens on iOS 27 instead of crashing at launch

## [1.15.0] - 2026-10-20

### Added

- Ethereum sign requests show what a contract call or EIP-712 message does when the ERC-7730 clear-signing registry describes it, and whether an auditor reviewed that description; it replaces the decoded fields, and the app's own Permit and SafeTx reviews only when reviewed. Settings can import a newer registry zip, and the online build can download one

### Fixed

- The transaction review shows the destination address for a call the app cannot decode and for a Uniswap Universal Router call
- A transaction is reviewed and signed for the chain it names itself, and refused when the request names another one
- The Android scanner reads codes again after going back to it from a review, and the camera is released as soon as the scanner is left
- The app no longer crashes when the system font size, display size or language changes while it is open, or when it returns after Android stopped it in the background
- A screen reader no longer reads the PUK or a generated recovery phrase while it is still blurred
- An EIP-712 message that writes an address with a wrong checksum can be signed and shows a warning on that row, and the EIP-712 review shows every address in its checksummed form
- In Settings, a text field's Revert and Save are scrolled above the keyboard as soon as they appear
- An EIP-712 message with a bytes value of odd hex length is refused instead of signed padded, and the SafeTx review shows such data as written instead of decoding it shifted

## [1.14.0] - 2026-10-07

### Added

- A personal_sign request shows its message as text on a Message tab, or as hex when the bytes are not UTF-8, and its ERC-191 Digest on a Digests tab with the same explanation and ERC-8213 link as the other digests
- Unblock PIN, under Keycard > Secrets and offered on the blocked-PIN error in place of Try again: set a new PIN, enter the card's PUK and tap

### Changed

- The privacy policy now covers the websites: keycardpal.com and fdroid.keycardpal.com load nothing from third parties, set no cookies and run no analytics
- Each ABI split APK carries its own `versionCode`: the universal APK and the Play bundle end in 0, `armeabi-v7a` in 1, `arm64-v8a` in 2, so an F-Droid repository can serve the split that fits the device and a universal install can still take a split as an update

### Fixed

- On iOS the keyboard closes when the PIN pad comes up, instead of staying open over the digits after typing a recovery phrase or SLIP39 share
- iOS builds work with Xcode 27, which rejected two CocoaPods resource bundles still set to their pods' own deployment targets below iOS 15
- The Bitcoin PSBT review shows the fee, which it never managed to before; when the PSBT leaves out how much an input holds, the review says the fee is unknown instead of leaving the row out
- The F-Droid repository at fdroid.keycardpal.com keeps the last three releases and refuses to publish an index that lacks the latest one; a rebuild between releases used to leave it serving 1.8.0
- Initializing a card now shows its PUK once the card is set up, behind a reveal, and still offers it when the tap is lost before the card confirms; earlier versions discarded it and left the card impossible to unblock after three wrong PINs
- The blocked-PIN error no longer names an "Unblock Card option" the app did not have
- "1 attempt left" is no longer written as "1 attempts left"

## [1.13.0] - 2026-09-28

### Added

- The Digests tab of an Ethereum sign request explains what the digest is and links to the ERC-8213 specification, opened in the browser or shown as a QR code when there is no network

### Changed

- Android release builds use R8's optimized resource shrinking, which drops resources the old name-matching heuristic kept
- Android release builds run R8's code optimization pass, which the default ProGuard file had switched off
- The offline build's bundled token logos are stored at 128 px instead of full size, and the token row decodes them at the size it draws
- On Android the app draws behind the system bars on every version, the way Android 15 and later already forced it to, and its bar icons stay light whatever the phone's light or dark setting
- React Native 0.87 with Android Gradle Plugin 9; building needs Node 22 and the Android 37 SDK platform
- The SeedQR scanner's rejection notice clears itself a moment after the camera moves off the offending code, replacing the "Tap to retry" control it needed back when a bad scan stopped the scanner
- The recovery phrase scanner reads Standard SeedQR and CompactSeedQR, and no longer reads hex-encoded entropy

### Fixed

- Recovery phrase and SLIP39 passphrases are normalized to NFKD, as BIP39 and SLIP-0039 require; a passphrase holding characters NFKD changes now derives a different key than earlier versions did
- The Inter font is now bundled in the Android app; the About, Welcome, loading, menu and license screens fell back to the system font. Its license is listed on the About screen
- The Keycard, Key pair, Key size and Secrets menus, the scan progress bar, the unverified-card warning and the pairing-password prompt now keep clear of the home indicator, the navigation bar and the status bar
- The recovery phrase check, the About screen and the SeedQR scanner no longer start a status-bar height below the header
- Simulating a transaction whose request carries no address now shows the PIN pad over the whole screen instead of inside the data panel
- On iOS the scanner reads every frame it decodes, so animated multi-part requests now complete and a rejected SeedQR can be scanned again without leaving the screen
- Tapping near the SeedQR icon no longer puts the cursor in the recovery phrase box instead of opening the scanner, and the keyboard can no longer reappear over the viewfinder
- The custom pairing password prompt keeps Continue and Cancel above the keyboard
- The Save button on Set card name stays above the keyboard in three-button navigation, where it sat partly behind it
- Tapping a text field in Settings scrolls it above the keyboard instead of leaving it hidden behind one, and the headings and helper text around it stay reachable by scrolling while the keyboard is up. This affected the WalletConnect Project ID, the ENS RPC URL and the three Tenderly fields

## [1.12.0] - 2026-09-24

### Changed

- Google Play releases now go to open testing first and are promoted to production by hand, so Play trails the GitHub and F-Droid builds by a few days
- The iOS build ships without the affiliate link and the Advertisement labels, pointing at the product site instead; a new check on the built bundle proves it carries neither. Android and the GitHub APKs are unchanged
- The About screen no longer names other mobile platforms, which an iOS app may not do
- The donation section is titled Donations and states that donations are voluntary and that nothing in the app is unlocked, changed or promised in return; the same words are in DONATE.md
- Updated vulnerable dependencies flagged by Dependabot (js-yaml, svgo, metro, @react-navigation/core); the `decode-uri-component` and `elliptic` alerts remain open because no patched release can be taken
- The online build no longer bundles the offline build's token logo index, which it never read
- The Google Play bundle keeps the dependency list Google reads to warn about vulnerable SDKs; the APKs still leave it out

### Fixed

- On iOS, tapping Cancel on Apple's NFC sheet now leaves the operation screen and clears the cached PIN, instead of leaving an empty screen with only the back arrow to get out of

## [1.11.1] - 2026-09-21

### Changed

- Release APKs no longer carry Google's encrypted description of the app's dependency tree, which Android's build tools add to the signature by default

## [1.11.0] - 2026-09-20

### Added

- Support for Keycards with applet 4.0, alongside 3.x cards; a new "Keycards in use" setting leaves out the menu entries and extra taps that only one kind of card needs

### Changed

- A Keycard with an applet older than 3.1 is now refused with a message that names both versions
- WalletConnect moved back to its last Apache-2.0 releases (`@reown/walletkit` 1.2.10); newer ones ship under a non-free license
- WalletConnect needs your own Project ID, entered in Settings, on every build including Google Play; without one a `wc:` code is ignored
- The offline build's JavaScript is now checked for online-only code on every pull request and in every release APK
- Release APKs now build byte-identically on any machine, so anyone can rebuild one and compare it with the published file
- The store description now covers both builds, and the F-Droid repository labels the affiliate links as `Ads` and the online build's optional services as `NonFreeNet`

### Fixed

- A PSBT whose input asks for a sighash type other than SIGHASH_ALL is now turned away when it is scanned, with a message naming the type and what it leaves free to change; such an input used to be signed with whatever type it asked for, so an approved signature could end up covering none of the outputs on the review
- A PSBT output is called change only once the tapped Keycard confirms it pays a key the card holds; the label used to be taken from the PSBT, which a hostile wallet could put on an output paying itself
- Release APKs no longer carry the IP address that the machine building them had on its network; React Native's Gradle plugin put it in every build, release included
- WalletConnect now uses the Project ID entered in Settings; builds without a built-in ID could not pair at all
- WalletConnect no longer connects to its relay when the app starts, only after a `wc:` code is scanned
- The About screen's license list now names the WalletConnect, NetInfo and text-encoding packages of the online build
- The success sheet now shows the outcome ("Card initialized") under its check mark instead of the last progress text ("Initializing...")
- Initializing a Keycard, or changing its PIN, PUK or pairing secret, no longer leaves the app on the finished screen under the success sheet instead of returning to the dashboard
- A Keycard that slips off the phone before the app has read it is now waited for in every operation, instead of ending card initialization or a factory reset with a connection-lost error
- The error sheet of card initialization and factory reset now has a working Try again button; it used to say "Tap your card to try again" while nothing was listening
- On iOS, a tap that stops to ask for a pairing password or to warn about a Keycard that may not be genuine no longer closes the NFC sheet with the operation's success message

## [1.10.0] - 2026-09-15

### Added

- Launch now paints the app background from the first frame until the loading screen takes over, on both platforms; iOS no longer shows a white launch screen
- Layout setting: choose tiles or a list for every menu screen with a two-icon control in Settings. Tiles is the default
- Buy-a-Keycard link in Settings and on the tap-your-Keycard prompt; opens the browser when the phone has a network connection, otherwise shows the link as a QR code (always a QR code in the offline build)
- Advertisement label next to every Buy a Keycard link, in the app, the README and the store listing

### Changed

- Stored preferences are read once at startup behind a loading screen showing the Keycard, the app name and the version, which fades into the first screen; menus, the PIN pad and the export-key notice no longer flicker from a default to the stored value
- Menu screens now show icon tiles by default, with a full-width tile leading when the count is odd; Scan stays the button at the bottom of the dashboard
- Menu rows and the About donation addresses now show a leading icon; coins use their currency symbol
- Key pair is split into BIP39 and SLIP39 groups under their own headings, and the entries drop the format from their labels
- The welcome screen's buy button now shows the QR code instead of opening the browser when the phone has no network connection
- The offline build no longer includes WalletConnect's native module, JNA, the Yttrium bindings, or NetInfo, and no longer declares `ACCESS_NETWORK_STATE` and `ACCESS_WIFI_STATE`

### Removed

- Discount code from the Keycard purchase card on the About and welcome screens; the buy link stays

### Fixed

- Scanning a SeedQR while importing a recovery phrase now asks for camera permission instead of opening a blank viewfinder, and the keyboard no longer covers the viewfinder
- The PIN keypad's bottom row (the 0 key) was hidden behind the Android navigation. The keypad now sits above it in both 3-button and gesture navigation
- Buy a Keycard on the About screen opened a browser even in the offline build; it now shows the link as a QR code like every other buy link

## [1.9.3] - 2026-09-04

## [1.9.2] - 2026-09-04

### Fixed

- The online build crashed on launch in 1.9.0 and 1.9.1, on every install source. The offline build was unaffected

## [1.9.1] - 2026-09-04

### Added

- Privacy policy page, served at fdroid.keycardpal.com/privacy.html alongside the F-Droid repo
- Releases now upload a `com.keycardpal` app bundle to Google Play as a draft; rollout stays manual. The Play copy is re-signed by Play App Signing, so it and the self-signed GitHub/F-Droid builds cannot replace each other — pick one install source

## [1.9.0] - 2026-09-04

### Added

- Full and pre-hashed EIP-712 sign requests (`dataType=2`) are now signable: the card signs the computed EIP-712 digest — the same digest shown in the review — instead of failing on raw bytes after PIN entry. Unclassifiable payloads now show a "cannot be signed" explanation in the review instead of a Sign button
- PIN entry now keeps the app's real navigation header instead of covering it with a full-screen dialog, so it has the same back button as every other screen, the iOS swipe-back gesture works, and leaving mid-entry cancels the card session
- Explainer on the Connect-software-wallet screen and above the exported-key QR code
- View Addresses now shows the full BIP32 derivation path (e.g. `m/44'/60'/0'/0/0`) under each address in the list and on the address detail screen, replacing the bare index column
- First-run welcome screen with a Keycard product photo explaining what the app does (hardware-held keys, air-gapped QR flow, NFC signing), plus a buy-Keycard button (browser link in the online build, QR code in the offline build); shown once, then remembered via a `welcome_seen` preference

### Changed

- Losing card contact during a read-only operation (signing, key export, address checks) no longer fails it: the app asks you to reposition the card and resumes on the next tap. Operations that write to the card still stop safely instead of retrying
- iOS now automatically reopens the NFC session after Apple's 60-second timeout (up to 2 restarts while the app is in the foreground) instead of failing immediately
- The dismissible buy-Keycard notice is gone from the dashboard; the purchase link now lives on the welcome screen and remains available on the About screen
- iOS now shows the operation's progress on Apple's NFC sheet — including the prompt to reposition the card after a connection loss — instead of leaving it on "Connected. Don't move your card." for the whole operation
- Importing a key pair (recovery phrase or backup check) now returns to a fresh Dashboard like every other completed Keycard operation, clearing the seed-entry screens from the navigation stack
- SeedQR scanning now opens from a QR icon inside the seed-phrase input instead of a separate "Scan SeedQR" button
- iOS back button now shows only the arrow instead of the previous screen's title text
- Renamed "Keypair" to "Key pair" across the menu and screen titles
- Dimmed the NFC indicator icon in menu lists
- New app icon: the orange Keycard "K" mark on a black background (iOS and Android)
- Updated vulnerable dependencies flagged by Dependabot (nanoid, js-yaml, brace-expansion, shell-quote, svgo, joi, ws, uuid, concurrent-ruby); `image-size` and `elliptic` alerts remain open because no patched releases exist

### Fixed

- Completing a Keycard operation on iOS now confirms what actually happened: Apple's NFC sheet names the operation — "Card name updated", "PIN changed", "Factory reset done" — instead of a bare "Success", and the app's own toast outlasts that sheet instead of counting down behind it, so it is readable once the sheet clears
- A PIN whose verification was interrupted by NFC connection loss is no longer silently resubmitted on the next tap: the cached PIN is discarded and the PIN pad is shown again, so every attempt against the card's 3-attempt counter is one the user explicitly made
- Ethereum signature `v` is now derived from the classified payload kind instead of sniffing the first byte of the payload: a personal-sign message or EIP-712 digest that happened to start with `0x01`/`0x02` no longer produces an invalid signature (`v = recId` instead of `27 + recId`)
- Malformed PSBTs are now rejected at scan time with a clear error instead of opening a review whose Sign button crashed; a failure while encoding the result QR after signing shows an error screen instead of doing nothing
- Navigating back during an active Keycard tap now cancels the NFC session on every Keycard screen; previously only Initialize Card and Change PIN/PUK did this, leaving the session running elsewhere
- The WalletConnect pairing screen's unsupported-proposal banner and the rejection reason sent to the dApp now come from one shared check with identical wording; previously the two could disagree about the same proposal
- Generated recovery-phrase list: two-digit word numbers (`10.`, `11.`, `12.`) no longer wrap onto a second line on iOS; the number column is now auto-width

## [1.8.0] - 2026-06-30

### Added

- Handle NFC availability
- Prompt for custom pairing password when default pairing fails; loop on wrong password with error feedback; show friendly message when pairing slots are full
- Show the master fingerprint (8 hex chars) as the active card's name when the card has no stored name, matching keycard-shell; display only, never written to the card

### Changed

- Release APKs are now named `keycard-pal-<flavor>-<buildType>-<abi>.apk` instead of `app-<flavor>-<buildType>-<abi>.apk`

### Fixed

- iOS archives were bundling the offline flavor because Metro's online/offline resolver requires the `ONLINE_BUILD=true` env var; export it from `ios/.xcode.env` so all iOS builds (dev and Archive) resolve to `.online` settings sections

## [1.7.0] - 2026-06-06

### Added

- (online) Tenderly transaction simulation: opt-in tab on the transaction review screen showing success/revert, asset changes, and a trace link; credentials configured in Settings
- (online) WalletConnect v2: connect a dApp via QR, sign `personal_sign` and `eth_signTypedData_v4` with Keycard, configure project ID in Settings
- Show ERC-8213 verification digests (Calldata Digest for transactions, EIP-712 Digest for typed data) so you can independently verify what you're signing
- (online) Add opt-in toggle in Settings to enable remote token image downloads; preference persisted via `preferencesStorage`, default off

### Changed

- Rename app from GapSign to Keycard Pal; package IDs changed to `com.keycardpal` / `com.keycardpal.offline`, domain to `keycardpal.com`, GitHub repo to `keycard-pal`
- PIN entry modal promoted to full-screen `Modal` in `NFCBottomSheet` so it covers the whole screen regardless of nesting depth
- Settings screen wrapped in `KeyboardAvoidingView` so bottom inputs are not hidden by the keyboard
- Reorder Settings screen: PIN pad scramble first, token images second, ENS last

### Fixed

- Contributors missing from the About screen; release build now merges the GitHub contributors API

## [1.6.2] - 2026-05-13

### Fixed

- Fix Metro env script deleted by preceding `clean` task before the bundle task executes; move file write to `doFirst` so it runs at execution time

## [1.6.1] - 2026-05-12

### Changed

- Bump GitHub Actions: `checkout@v6`, `setup-node@v6`, `setup-java@v5`; use Node 22 in CI and release workflows

### Fixed

- Fix `createBundle*JsAndAssets` Metro env script not being generated when React Native Gradle plugin registers bundle tasks lazily; switch from `tasks.findByName` to `tasks.matching { }.configureEach`

## [1.6.0] - 2026-05-12

### Added

- Add opt-in PIN pad scramble toggle in Settings (default: fixed layout)
- Add opt-in ENS reverse resolution: toggle + custom RPC URL in Settings, ENS name display on address rows, "no ens" indicator for unregistered addresses
- Add iOS camera native module (`CameraView`) for QR code scanning
- Add `NFCError` overlay for iOS NFC error and cancellation states

### Changed

- Rename "Support development" section to "Buy me a coffee" with updated copy

### Fixed

- Fix system UI dark theme: navigation bar, status bar, and safe area background now match app background on all screens

## [1.5.0] - 2026-05-06

### Added

- Add pairing slot management screen: check remaining slots, unpair any slot
- Add SeedQR scan support for mnemonic import/verify
- Add special review renderers for EIP-712 Permit, PermitSingle, SafeTx, and Uniswap Universal Router calls
- Bundle offline token logo assets for the no-INTERNET Android flavor while keeping remote token logos for network-enabled builds

### Changed

- Enforce seed review on generate: 30s mandatory timer on word/share display, return to word list after 3 wrong verify answers (keycard-shell parity)
- Apply EIP-55 checksum formatting and shell-style address chunk coloring to displayed addresses
- Optimize PIN pad key rendering for better responsiveness on older phones

### Fixed

- Show friendly error when tapping a card with no master key instead of crashing with SW 0x6985
- Fix `crypto-hdkey` ETH export: use master key (`m`) fingerprint as `origin.sourceFingerprint` and set `parentFingerprint` on the HDKey (fixes Ambire and strict BIP32 wallets)
- Accept ERC-4527 EIP-2930 transactions encoded as `dataType=4` typed transaction QR requests

## [1.4.0] - 2026-05-02

### Changed

- Replace ML Kit barcode scanner with ZXing; offline flavor no longer declares INTERNET or storage permissions

## [1.3.0] - 2026-04-30

### Added

- Read Keycard names during NFC sessions and add a Keycard menu action to set or clear the on-card name
- Self-hosted F-Droid repository at fdroid.gapsign.tech; published automatically on each tagged release via GitHub Actions

## [1.2.0] - 2026-04-29

### Added

- Expanded Jest coverage for signing utilities and wallet workflow screens
- Bundled ABI selector metadata generated from an Etherscan-backed ABI snapshot; transaction review decodes known contract calls and flags NFT operator approvals
- Bundled ERC-20 token metadata (1441 tokens, Uniswap default list v20.0.0); ERC-20 review shows symbol, formatted amounts, and token logo (offline flavor skips logo fetch)
- Bundled chain metadata (2593 chains, chainid.network snapshot); transaction review shows chain name and native currency symbol instead of raw chain ID and hardcoded "ETH"

### Changed

- Revert F-Droid build server workarounds by restoring Gradle 9.3.1 and AsyncStorage 3.0.2

## [1.1.0] - 2026-04-28

### Added

- Codecov coverage upload in CI and a live README coverage badge
- Decode ERC-20 calldata (`transfer`, `transferFrom`, `approve`) in transaction review; show unlimited approval warning
- Detect and label pre-hashed EIP-712 payloads (`0x1901`) with domain separator and message hash
- `full` (`tech.gapsign`) and `offline` (`tech.gapsign.offline`) Android build flavors
- QR code fallback for external links so air-gapped users can scan URLs on another device

### Fixed

- EIP-712 JSON decode for minified or non-round-tripping UTF-8 payloads; prettify JSON display

## [1.0.3] - 2026-04-27

### Changed

- Publish signed universal APKs and SHA256 checksums in GitHub releases
- Reduce release APK size with minification, resource shrinking, and ARM-only release splits

## [1.0.2] - 2026-04-27

### Changed

- Downgrade @react-native-async-storage/async-storage to 1.24.0 to remove local maven repo incompatible with F-Droid build server

## [1.0.1] - 2026-04-27

### Fixed

- Downgrade Gradle wrapper to 8.14.2 for F-Droid build server compatibility

## [1.0.0] - 2026-04-27

### Added

- Scramble PIN pad digit layout on mount and on each new error to prevent shoulder-surfing
- F-Droid release metadata, store listing text, and unsigned Android release artifact workflow
- About screen with app description, Keycard link, donation addresses, contributors, and license list
- Keycard menu and NFC action indicators so every visible NFC-triggering action shows the `Icons.nfcActivate` marker
- Dismissible dashboard Keycard purchase notice

### Changed

- Migrate Jest screen and hook tests to React Native Testing Library

### Fixed

- Update vulnerable transitive npm packages and require patched Active Support versions
- Fix QRResult screen showing "Show signature to the wallet" title during wallet key export flow

## [0.9.0] - 2026-04-09

### Added

- Add Ledger Live and Ledger Legacy export via `crypto-hdkey` with EIP-4527 `source` and `children` fields
- Add mnemonic verification flow: enter recovery phrase, tap Keycard, confirm fingerprint match
- Add SLIP39 Shamir share generation, import, and verification flows

### Changed

- Centralize all colors in `theme.ts`; replace hardcoded hex strings throughout components and screens with theme tokens
- Use `keycard-sdk` BIP32 helpers for exported key TLV parsing and public key compression
- Replace deprecated dependencies: ESLint v8→v9 flat config, vector-icons→MDI per-family package, RecoverableSignature for eth signature TLV parsing

### Fixed

- Reject unsupported `btc-sign-request` data types instead of treating them as legacy Bitcoin messages

## [0.8.0] - 2026-04-06

### Added

- Add Bitcoin PSBT signing support
- Add Bitcoin message signing support via BIP-322, including crypto-psbt detection and btc-sign-request / btc-signature QR flows
- Add Bitget multi-account export via crypto-multi-accounts UR
- Add EIP-2930 (type 0x01) transaction signing support
- Add decoded EIP-712 domain and message display before signing

### Fixed

- Fix Ethereum `crypto-hdkey` exports to include source fingerprints for Rabby compatibility
- Fix SIWE / personal_sign (`dataType=3`) failing with Invalid MAC by applying EIP-191 prefix hash before signing
- Fix QRScannerScreen camera staying active when navigating away by gating render on `useIsFocused`
- Fix malformed `eth-sign-request` payloads silently passing through by validating transaction sign data on UR parse
- Fix PIN pad bottom key obscured by Android gesture navigation bar

## [0.7.0] - 2026-03-23

### Added

- Add Change Secrets flow

## [0.6.0] - 2026-03-21

### Added

- Genuine Keycard verification before first pairing
- Import recovery phrase (12/24 words + optional passphrase)
- Wrong PIN feedback: remaining attempts shown under PIN field, card locked message when no attempts remain
- BIP39 passphrase support for key generation (12 and 24 word variants)
- Mid-operation NFC disconnect shows nudge instead of error

### Fixed

- Address menu: removed duplicate top padding that caused a gap below the navigation header
- Address list FlatList performance fix (memoized renderItem/keyExtractor)

## [0.5.0] - 2026-03-16

### Added

- Address list

### Changed

- Unified UI design across all screens

## [0.4.0] - 2026-03-12

### Added

- Generate keypair flow

## [0.3.0] - 2026-03-11

### Added

- Initialize Keycard flow
- Factory reset flow

## [0.2.0] - 2026-03-04

### Added

- Connect software wallet flow (export extended public key via QR)

## [0.1.0] - 2025-02-22

### Added

- Scanning QR code from compatible Ethereum wallets
- Signing transaction with Keycard
- Scan back result QR code into the compatible Ethereum wallet

[Unreleased]: https://github.com/mmlado/keycard-pal/compare/v1.19.0...HEAD
[1.19.0]: https://github.com/mmlado/keycard-pal/compare/v1.18.0...v1.19.0
[1.18.0]: https://github.com/mmlado/keycard-pal/compare/v1.17.0...v1.18.0
[1.17.0]: https://github.com/mmlado/keycard-pal/compare/v1.16.0...v1.17.0
[1.16.0]: https://github.com/mmlado/keycard-pal/compare/v1.15.1...v1.16.0
[1.15.1]: https://github.com/mmlado/keycard-pal/compare/v1.15.0...v1.15.1
[1.15.0]: https://github.com/mmlado/keycard-pal/compare/v1.14.0...v1.15.0
[1.14.0]: https://github.com/mmlado/keycard-pal/compare/v1.13.0...v1.14.0
[1.13.0]: https://github.com/mmlado/keycard-pal/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/mmlado/keycard-pal/compare/v1.11.1...v1.12.0
[1.11.1]: https://github.com/mmlado/keycard-pal/compare/v1.11.0...v1.11.1
[1.11.0]: https://github.com/mmlado/keycard-pal/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/mmlado/keycard-pal/compare/v1.9.3...v1.10.0
[1.9.3]: https://github.com/mmlado/keycard-pal/compare/v1.9.2...v1.9.3
[1.9.2]: https://github.com/mmlado/keycard-pal/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/mmlado/keycard-pal/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/mmlado/keycard-pal/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/mmlado/keycard-pal/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/mmlado/keycard-pal/compare/v1.6.2...v1.7.0
[1.6.2]: https://github.com/mmlado/keycard-pal/compare/v1.6.1...v1.6.2
[1.6.1]: https://github.com/mmlado/keycard-pal/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/mmlado/keycard-pal/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/mmlado/keycard-pal/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/mmlado/keycard-pal/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/mmlado/keycard-pal/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/mmlado/keycard-pal/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/mmlado/keycard-pal/compare/v1.0.3...v1.1.0
[1.0.3]: https://github.com/mmlado/keycard-pal/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/mmlado/keycard-pal/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/mmlado/keycard-pal/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/mmlado/keycard-pal/compare/v0.9.0...v1.0.0
[0.9.0]: https://github.com/mmlado/keycard-pal/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/mmlado/keycard-pal/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/mmlado/keycard-pal/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/mmlado/keycard-pal/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/mmlado/keycard-pal/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/mmlado/keycard-pal/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/mmlado/keycard-pal/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/mmlado/keycard-pal/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/mmlado/keycard-pal/compare/294c1212cfd8d1738b5eb90bbb33aa02adee139c...v0.1.0
