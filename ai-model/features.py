FEATURES = [
    "profile_pic",
    "username_digit_ratio",
    "full_name_words",
    "bio_length",
    "external_url",
    "verified",
    "business",
    "posts",
    "followers",
    "following",
]

FEATURE_DESCRIPTIONS = {
    "profile_pic": "1 if the account has a profile picture, otherwise 0",
    "username_digit_ratio": "Digits in the username divided by username length",
    "full_name_words": "Number of words in the profile's full name",
    "bio_length": "Length of the profile bio (capped at 150 characters)",
    "external_url": "1 if the profile has an external link, otherwise 0",
    "verified": "1 if the account is verified, otherwise 0",
    "business": "1 if the account is a business account, otherwise 0",
    "posts": "Number of posts on the account",
    "followers": "Number of followers",
    "following": "Number of accounts the profile follows",
}

TARGET = "is_fake"
