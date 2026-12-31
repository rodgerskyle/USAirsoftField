import React, { useEffect, useState } from "react";
import { matchPath, useNavigate, useLocation } from 'react-router-dom';
import { withFirebase } from '../Firebase';
import * as ROLES from "./roles";

const Redirect = ({ firebase }) => {
    const [user, setUser] = useState(null);
    const navigate = useNavigate();
    const location = useLocation();

    const waiverlocations = [
        "/dashboard", "/dashboard/signup", "/dashboard/renewal",
        "/dashboard/waiverform", "/dashboard/waiverlookup",
        "/dashboard/rentalform", "/dashboard/scanwaiver",
        "/signout", "/login", "/dashboard/freegames",
        "/dashboard/birthday"
    ];

    const staticlocations = [
        "/dashboard/waiverform", "/signout", "/login"
    ];

    useEffect(() => {
        const unsubscribe = firebase.onAuthUserListener(
            (user) => setUser(user),
            () => setUser(null)
        );

        return () => unsubscribe();
    }, [firebase]);

    useEffect(() => {
        if (user && user.roles[ROLES.WAIVER]) {
            const { pathname, search } = location;
            if (matchPath('/tech-work/ipad', pathname)) return;
            if (matchPath('/tech-work', pathname)) {
                if (user.roles[ROLES.STATIC]) navigate('/tech-work/ipad', { replace: true });
                return;
            }
            const canBrowsePatches = matchPath('/virtual-patches', pathname);
            const canBrowsePolls = matchPath('/live-polls', pathname);
            const canSendSuggestions = matchPath('/suggestions', pathname);
            const canUsePlayerTools = matchPath('/player-hub', pathname)
                || matchPath('/player-comparison', pathname)
                || matchPath('/player-milestones/:id', pathname)
                || matchPath('/privacy', pathname)
                || matchPath('/emailoptout/:secret?', pathname)
                || matchPath('/terms', pathname)
                || matchPath('/group-check-in', pathname)
                || matchPath('/information/rules/*', pathname);
            const canBrowseLeaderboard = matchPath('/leaderboard/:view?', pathname)
                || matchPath('/team-leaderboard', pathname)
                || matchPath('/admin/leaderboard-tv', pathname)
                || matchPath('/barracks-tv', pathname);
            const canViewMembership = matchPath('/pricing', pathname)
                && new URLSearchParams(search).get('section') === 'membership';
            if (user.roles[ROLES.STATIC] && !staticlocations.includes(location.pathname)) {
                navigate("/dashboard/waiverform");
            } else if (matchPath('/admin/rentalform', pathname)) {
                navigate({ pathname: '/dashboard/rentalform', search }, { replace: true });
            } else if (!waiverlocations.includes(pathname) && !canBrowsePatches && !canBrowsePolls && !canSendSuggestions && !canUsePlayerTools && !canBrowseLeaderboard && !canViewMembership) {
                navigate("/dashboard");
            }
        }
    }, [user, location, navigate]);

    return null;
};

export default withFirebase(Redirect);
