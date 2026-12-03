// Payloads from upstream src/minimax/types.rs and fetch.rs.
export const LIVE_BODY = `{
    "model_remains": [
        {"start_time":1785164400000,"end_time":1785182400000,"model_name":"general",
         "current_interval_remaining_percent":99,
         "weekly_start_time":1785110400000,"weekly_end_time":1785715200000,
         "current_weekly_remaining_percent":80},
        {"start_time":1785110400000,"end_time":1785196800000,"model_name":"video",
         "current_interval_remaining_percent":100,
         "weekly_start_time":1785110400000,"weekly_end_time":1785715200000,
         "current_weekly_remaining_percent":100}
    ],
    "base_resp": {"status_code":0,"status_msg":"success"}
}`;

export const GENERAL_ONLY = `{
    "model_remains": [{
        "start_time": 1785164400000, "end_time": 1785182400000,
        "model_name": "general",
        "current_interval_remaining_percent": 40,
        "weekly_start_time": 1785110400000, "weekly_end_time": 1785715200000,
        "current_weekly_remaining_percent": 55
    }],
    "base_resp": {"status_code": 0, "status_msg": "success"}
}`;
