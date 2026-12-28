import { logout } from "../../server/login.js";

export const onRequestPost = ({ request }) => logout(request);
