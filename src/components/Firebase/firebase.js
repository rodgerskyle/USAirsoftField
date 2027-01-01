import { initializeApp } from 'firebase/app';
import {
    connectAuthEmulator, getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
    signOut, sendPasswordResetEmail, updatePassword, updateEmail,
    reauthenticateWithCredential, EmailAuthProvider
} from 'firebase/auth';
import { ref as db_ref } from 'firebase/database';
import { connectDatabaseEmulator, getDatabase, onValue } from 'firebase/database';
import { ref as st_ref } from 'firebase/storage';
import { getStorage } from 'firebase/storage';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { officialAccountRoles } from '../constants/roles';

// import 'firebase/compat/auth';
// import 'firebase/compat/database';
// import 'firebase/compat/storage';
// import 'firebase/compat/functions';
// import 'firebase/compat/analytics'

const config = {
    apiKey: process.env.REACT_APP_API_KEY,
    authDomain: process.env.REACT_APP_AUTH_DOMAIN,
    databaseURL: process.env.REACT_APP_DATABASE_URL,
    projectId: process.env.REACT_APP_PROJECT_ID,
    storageBucket: process.env.REACT_APP_STORAGE_BUCKET,
    messagingSenderId: process.env.REACT_APP_MESSAGING_SENDER_ID,
    appId: process.env.REACT_APP_APP_ID,
    measurementId: process.env.REACT_APP_MEASUREMENT_ID
};

class Firebase {
    constructor() {
        const rentalSandbox = process.env.REACT_APP_USAW_RENTAL_CARDS === 'sandbox';
        if (rentalSandbox && (!config.projectId?.startsWith('demo-') ||
            !['localhost','127.0.0.1'].includes(window.location.hostname))) {
            throw new Error('Rental sandbox requires a local demo project.');
        }
        const app = initializeApp(rentalSandbox ? {
            projectId:config.projectId, apiKey:'demo-key', authDomain:'localhost',
            databaseURL:'https://' + config.projectId + '-default-rtdb.firebaseio.com',
            storageBucket:config.projectId + '.appspot.com',
        } : config)
        // app.analytics()

        this.auth = getAuth(app);
        this.db = getDatabase(app);
        this.st = getStorage(app);
        this.func = getFunctions(app);
        this.ns_auth = getAuth(app);
        if (rentalSandbox) {
            connectAuthEmulator(this.auth, 'http://127.0.0.1:9099');
            connectDatabaseEmulator(this.db, '127.0.0.1', 9000);
            connectFunctionsEmulator(this.func, '127.0.0.1', 5001);
        }
    }
    // *** Auth API ***
    doCreateUserWithEmailAndPassword = (email, password) =>
        createUserWithEmailAndPassword(this.auth, email, password);

    doSignInWithEmailAndPassword = (email, password) =>
        signInWithEmailAndPassword(this.auth, email, password);

    doSignOut = () => signOut(this.auth);

    doPasswordReset = email => sendPasswordResetEmail(this.auth, email);

    doPasswordUpdate = password =>
        updatePassword(this.auth.currentUser, password);

    doEmailUpdate = email =>
        updateEmail(this.auth.currentUser, email)

    doReauthenticate = (email, password) =>
        reauthenticateWithCredential(this.auth.currentUser, EmailAuthProvider.credential(email, password));

    // *** Merge Auth and DB User API *** //
    onAuthUserListener = (next, fallback) => {
        let unsubscribePlayer;
        const unsubscribeAuth = this.auth.onAuthStateChanged(authUser => {
            unsubscribePlayer?.();
            if (!authUser) {
                fallback();
                return;
            }
            unsubscribePlayer = onValue(this.user(authUser.uid), snapshot => {
                if (this.auth.currentUser !== authUser) return;
                const dbUser = snapshot.val();
                if (!dbUser || dbUser.accountRemovedAt) {
                    fallback();
                    if (dbUser?.accountRemovedAt) void this.doSignOut().catch(() => {});
                    return;
                }
                next({ email: authUser.email, ...dbUser, roles: officialAccountRoles(dbUser.roles), uid: authUser.uid });
            }, fallback);
        });
        return () => {
            unsubscribeAuth();
            unsubscribePlayer?.();
        };
    };

    // Functions API

    createTeam = () => httpsCallable(this.func, 'createTeam');

    manageTeam = () => httpsCallable(this.func, 'manageTeam');

    acceptRequest = () => httpsCallable(this.func, 'acceptRequest');

    kickMember = () => httpsCallable(this.func, 'kickMember');

    quitTeam = () => httpsCallable(this.func, 'quitTeam');

    disbandTeam = () => httpsCallable(this.func, 'disbandTeam');

    requestTeam = () => httpsCallable(this.func, 'requestTeam');

    mergeUsers = () => httpsCallable(this.func, 'mergeUsers');

    sendPartyOrganizerText = () => httpsCallable(this.func, 'sendPartyOrganizerText');

    sendMail = () => httpsCallable(this.func, 'sendMail');

    createPrivilegedUser = () => httpsCallable(this.func, 'createPrivilegedUser');

    emailOptMenu = () => httpsCallable(this.func, 'emailOptMenu');

    manageProfile = () => httpsCallable(this.func, 'manageProfile');

    updatePlayerSignInEmail = () => httpsCallable(this.func, 'updatePlayerSignInEmail');

    permanentlyDeletePlayerAccount = () => httpsCallable(this.func, 'permanentlyDeletePlayerAccount');

    checkRecaptcha = () => httpsCallable(this.func, 'checkRecaptcha');

    sendReceipt = () => httpsCallable(this.func, 'sendReceipt');

    submitWaiver = () => httpsCallable(this.func, 'submitWaiver');

    // Reuse this app's existing default us-central1 Functions instance.
    submitGuestWaiverV2 = () => httpsCallable(this.func, 'submitGuestWaiverV2');

    // Storage Database API

    membersWaivers = pdf => st_ref(this.st, `waivers/members/${pdf}`);

    nonmembersWaivers = pdf => st_ref(this.st, `waivers/non-members/${pdf}`);

    waiversList = () => st_ref(this.st, `waivers/non-members`);

    pictures = img => st_ref(this.st, `images/${img}`);

    teamsPictures = img => st_ref(this.st, `teams/${img}`);

    emailAttachment = () => st_ref(this.st, 'email/emailattachment.png');

    signature = (filename) => st_ref(this.st, 'signatures/' + filename);

    // User API

    user = uid => db_ref(this.db, `users/${uid}`);

    users = () => db_ref(this.db, 'users');

    // Email List API

    emailList = (email) => db_ref(this.db, `emaillist/${email}`)

    emails = () => db_ref(this.db, `emaillist`)

    // Email Templates

    emailTemplateDefault = () => db_ref(this.db, `emailtemplates/default`)

    emailTemplate = (template) => db_ref(this.db, `emailtemplates/list/${template}`)

    emailTemplates = () => db_ref(this.db, `emailtemplates`)

    // Videos API

    videos = () => db_ref(this.db, 'videos/')

    // Rental Forms API

    rentals = () => db_ref(this.db, 'rentals/')

    rentalOptions = () => db_ref(this.db, 'rentals/options/')

    birthdayHolds = () => db_ref(this.db, 'rentals/birthdayHolds/')

    rentalGroups = () => db_ref(this.db, 'rentals/group/')

    rentalGroup = (i) => db_ref(this.db, 'rentals/group/' + i)

    participantsRentals = (i, id) => db_ref(this.db, 'rentals/group/' + i + '/participants/' + id)

    availableRentals = (i) => db_ref(this.db, 'rentals/group/' + i + '/available/')

    // Team API

    team = name => db_ref(this.db, `teams/${name}`);

    teams = () => db_ref(this.db, `teams`);

    // UID API

    uid = () => this.auth.currentUser.uid;

    // Waivers Amount API and validation

    numWaivers = () => db_ref(this.db, 'waivers');

    validatedWaiver = file => db_ref(this.db, `waivers/validated/${file}`);

    validatedWaivers = () => db_ref(this.db, 'waivers/validated');

    digitalWaivers = () => db_ref(this.db, 'digital_waivers');

    digitalWaiver = (ref) => db_ref(this.db, `digital_waivers/${ref}`);

    bannedNames = () => db_ref(this.db, 'banned_names');

    bannedName = (id) => db_ref(this.db, `banned_names/${id}`);

    // Calendar API

    calendar = () => db_ref(this.db, `calendar`);

    calendarEvent = i => db_ref(this.db, `calendar/${i}`);

    // Schedule API

    schedule = () => db_ref(this.db, `schedule`);

    scheduleEvent = i => db_ref(this.db, `schedule/${i}`);

    waivers = () => db_ref(this.db, 'waivers/validated');

}

export default Firebase;
